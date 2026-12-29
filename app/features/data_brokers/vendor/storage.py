"""Where the tool keeps your things: one state file and an outbox folder in your home, and the lists shipped with it."""

import contextlib
import errno
import json
import os
import shutil
import stat
import sys
import tempfile
import threading
import time
from pathlib import Path

from app.system.settings import calc_settings_dir

from . import errors, pages


def _resolve_data_dir() -> Path:
    if getattr(sys, 'frozen', False) and hasattr(sys, '_MEIPASS'):
        frozen_dir = Path(sys._MEIPASS) / 'app' / 'features' / 'data_brokers' / 'vendor' / 'data'
        if frozen_dir.is_dir():
            return frozen_dir
    return Path(__file__).resolve().parent / 'data'


# The lists shipped with the tool: brokers.json, more_brokers.json, platforms.json and learned.json.
DATA = _resolve_data_dir()


def only_you(path, mode):
    """Your name, email and city are in these files. On a computer you share, other accounts get no way in."""
    try:
        os.chmod(path, mode)
    except OSError:
        pass


def home():
    default_dir = Path(calc_settings_dir()) / 'data_brokers'
    path, ours = Path(os.environ.get('FDB_HOME') or default_dir), not os.environ.get('FDB_HOME')
    if not path.exists():
        path.mkdir(parents=True, exist_ok=True)
        ours = True
    if ours:  # a folder FDB_HOME names that was already there is yours to arrange; what the tool puts in it is closed below
        only_you(path, 0o700)
    return path


# FOSSEverything: Schema migration so existing users' state.json upgrades cleanly without data loss.
STATE_VERSION = 4
DEFAULT_MAIL_SETTINGS = {
    'smtp_host': '',
    'smtp_port': 587,
    'smtp_tls': 'starttls',
    'imap_host': '',
    'imap_port': 993,
    'imap_tls': 'ssl',
    'remember_password': False,
    'delay_seconds': 2.0,
    'daily_batch_limit': 0,
    'again_days': 180,
}


def migrate_state(state):
    """Migrate older state.json layouts to the current schema cleanly and idempotently."""
    from . import person  # local import avoids circular dependency at module load

    if not isinstance(state, dict):
        return {'state_version': STATE_VERSION, 'profile': None, 'brokers': {}, 'requests': {}, 'wizard_completed': False, 'mail_settings': dict(DEFAULT_MAIL_SETTINGS)}
    for key, empty in (('profile', None), ('brokers', {}), ('requests', {}), ('skip', []), ('mail', []), ('read', []), ('learned', []), ('daily_send_log', {}), ('last_replies', []), ('registry_sources', {})):
        if key not in state or state[key] is None and empty is not None:
            state[key] = list(empty) if isinstance(empty, list) else dict(empty) if isinstance(empty, dict) else empty
    if 'business' not in state:
        state['business'] = True
    state['wizard_completed'] = bool(state.get('wizard_completed', False))
    saved_mail = state.get('mail_settings') if isinstance(state.get('mail_settings'), dict) else {}
    # Never allow plaintext email passwords persisted inside state.json
    saved_mail.pop('password', None)
    saved_mail.pop('smtp_password', None)
    state['mail_settings'] = {**DEFAULT_MAIL_SETTINGS, **saved_mail, 'remember_password': bool(saved_mail.get('remember_password', False))}
    profile = state.get('profile')
    if isinstance(profile, dict):
        place_val = str(profile.get('place') or 'us_other').strip().lower()
        aliases = {'ca': 'california', 'va': 'virginia', 'co': 'colorado', 'ct': 'connecticut', 'ut': 'utah',
                   'tx': 'texas', 'or': 'oregon', 'fl': 'florida', 'mt': 'montana', 'de': 'delaware',
                   'ia': 'iowa', 'ne': 'nebraska', 'nh': 'new_hampshire', 'nj': 'new_jersey', 'tn': 'tennessee',
                   'mn': 'minnesota', 'md': 'maryland', 'in': 'indiana', 'ky': 'kentucky', 'ri': 'rhode_island'}
        profile['place'] = aliases.get(place_val, place_val)
        state['profile'] = person.normalize_profile(profile)
    for req in state.get('requests', {}).values():
        if isinstance(req, dict):
            req.setdefault('answers', [])
            req.setdefault('log', [])
            req.setdefault('sent_at', 0)
            req.setdefault('due_at', 0)
    state['state_version'] = max(int(state.get('state_version') or 0), STATE_VERSION)
    return state


def load():
    """Your state, as the last run left it. A file that is there but cannot be read is never treated as a fresh start:
    that would forget every letter that went out, and write them all again."""
    file = home() / 'state.json'
    if not file.exists():
        return migrate_state({'profile': None, 'brokers': {}, 'requests': {}})
    try:
        state = json.loads(file.read_text(encoding='utf-8'))
    except ValueError:
        state = None
    if not isinstance(state, dict):
        state = damaged(file, file.with_suffix('.bak'))
    return migrate_state(state)


def damaged(file, backup):
    """state.json is there and is not a state: cut short, emptied, or overwritten by something else. `backup` is the copy
    of the state as it was one save earlier, if a save has been made since this version was installed (check
    backup.exists()). Return the state to carry on with, or raise errors.Oops with what the person should do."""
    # Stop and tell. The earlier copy is one save behind: carrying on from it unasked could forget a letter that was
    # already sent and send it again. So nothing is changed here, and the person decides.
    said = 'Your record of what was sent cannot be read: ' + str(file) + ' is damaged. Nothing was changed and nothing was sent.\n'
    if backup.exists():
        raise errors.Oops(said + 'A copy from one step earlier is next to it: ' + str(backup) + '. To go back to it, keep the damaged file under another name, '
                          'then copy ' + backup.name + ' to ' + file.name + '. The copy may be missing your last step, so look at "status" before you send anything.')
    raise errors.Oops(said + 'There is no earlier copy. To start again, move that file somewhere else (keep it: it may still be readable by eye) and run "setup".')


def _ensure_writable(path):
    """Clear read-only file attribute on Windows before replacing or copying."""
    try:
        if path.exists():
            os.chmod(path, stat.S_IWRITE | stat.S_IREAD)
    except OSError:
        pass


def save(state):
    # FOSSEverything fix: serialize saves across threads, use unique temp files, and retry transient Windows file locks.
    with _PROCESS_LOCK:
        file = home() / 'state.json'
        file.parent.mkdir(parents=True, exist_ok=True)
        payload = json.dumps(state, indent=1, ensure_ascii=False)
        fd, raw_temp = tempfile.mkstemp(prefix='state.', suffix='.tmp', dir=str(file.parent))
        temp = Path(raw_temp)
        try:
            with os.fdopen(fd, 'w', encoding='utf-8') as fh:
                fh.write(payload)
                fh.flush()
                try:
                    os.fsync(fh.fileno())
                except OSError:
                    pass
            only_you(temp, 0o600)
            if file.exists():  # the state as it was before this save: the way back if this file is ever damaged
                bak = file.with_suffix('.bak')
                _ensure_writable(bak)
                shutil.copyfile(file, bak)
                only_you(bak, 0o600)
            _ensure_writable(file)
            for attempt in range(6):
                try:
                    os.replace(temp, file)
                    break
                except PermissionError:
                    if attempt == 5:
                        raise
                    time.sleep(0.03 * (attempt + 1))
            only_you(file, 0o600)
        finally:
            if temp.exists():
                try:
                    temp.unlink()
                except OSError:
                    pass
        pages.refresh_pages(state)


LOCK_WAIT = 10  # seconds a run waits for another to finish before it says so and stops
_PROCESS_LOCK = threading.RLock()
_THREAD_HELD = threading.local()


BUSY = {errno.EACCES, errno.EAGAIN, errno.EWOULDBLOCK, errno.EDEADLK}  # what a system says when another run holds the lock


def take(handle):
    """True when this run may go ahead, False when another run holds the lock. A system or a folder that has no such
    locks (some network drives) is as it always was: the run goes ahead."""
    try:
        if os.name == 'nt':
            import msvcrt
            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except ImportError:
        pass
    except OSError as problem:
        return problem.errno not in BUSY
    return True


@contextlib.contextmanager
def one_at_a_time(wait=None):
    """From reading the state to saving it, one run at a time. Two at once (a scheduled "auto" while you "send") would
    each save what it read, and the later save would forget what the earlier one recorded: a letter that went out
    would be a draft again, and would go out twice. The system holds the lock and lets go of it when the run ends,
    however it ends, so a run that crashed never blocks the next."""
    # FOSSEverything fix: guard across both threads (RLock + thread-local depth) and processes (state.lock).
    depth = getattr(_THREAD_HELD, 'depth', 0)
    if depth:  # this thread already holds the lock
        yield
        return
    with _PROCESS_LOCK:
        try:
            handle = open(home() / 'state.lock', 'a+')
        except OSError:  # a folder that takes no new file: no lock, as before, and the save says what is wrong
            handle = None
        try:
            until = time.monotonic() + (LOCK_WAIT if wait is None else wait)
            while handle and not take(handle):
                if time.monotonic() >= until:
                    raise errors.Oops('Another run of this tool is still working (a scheduled "auto", or a window you left open in the middle of something). '
                                      'Nothing was changed. Try again when it has finished.')
                time.sleep(0.2)
            _THREAD_HELD.depth = 1
            try:
                yield
            finally:
                _THREAD_HELD.depth = 0
        finally:
            if handle:
                handle.close()  # closing the file lets go of the lock


def outbox(name):
    folder = home() / 'outbox'
    folder.mkdir(exist_ok=True)
    only_you(folder, 0o700)
    return folder / name
