"""Sending through your own mailbox: drafts on disk, and SMTP with an app password that is never saved."""

import email
import email.utils
import os
import smtplib
import ssl
import time
from email.message import EmailMessage

from . import addresses, errors, storage


# You do not need to pay for an email service. A free mailbox sends these letters fine.
# These are the sending servers of the common free providers; the tool picks one from your address.
FREE_MAIL = {'gmail.com': 'smtp.gmail.com', 'googlemail.com': 'smtp.gmail.com', 'outlook.com': 'smtp-mail.outlook.com', 'hotmail.com': 'smtp-mail.outlook.com',
             'live.com': 'smtp-mail.outlook.com', 'yahoo.com': 'smtp.mail.yahoo.com', 'icloud.com': 'smtp.mail.me.com', 'me.com': 'smtp.mail.me.com'}
SMTP_HELP = ('Sending from here uses your own free mailbox. Create an "app password" in your email account\'s security settings '
             '(the provider needs two-step sign-in turned on first), then run "send" and paste it when asked. It is never saved. '
             'For a provider it does not know, "send" asks for the sending server too (FDB_SMTP_HOST skips that question; add FDB_SMTP_PORT=465 if the server only takes encrypted connections there). No app password? Use the send page instead; it needs nothing.')


def smtp_host(profile):
    return os.environ.get('FDB_SMTP_HOST') or FREE_MAIL.get(addresses.email_domain(profile['email']), '')


def check_sign_in(profile):
    """Outlook.com, Hotmail and Live take only Microsoft's own sign-in (Modern Auth, OAuth2), never a password or an app
    password: https://support.microsoft.com/office/d088b986-291d-42b8-9564-9c414e2aa040 (issue 52). Say so before
    asking for a password the mailbox refuses whatever it is."""
    if smtp_host(profile) == FREE_MAIL['outlook.com'] or addresses.email_domain(profile.get('email')) in ('outlook.com', 'hotmail.com', 'live.com'):
        raise errors.Oops('Outlook.com, Hotmail and Live mailboxes take only Microsoft\'s own sign-in, not a password or app password, '
                   'so this tool cannot send or read mail there. Create a free Gmail/Yahoo/iCloud burner mailbox or use the send page instead.')


def make_email(profile, to, subject, body, cte=None):
    message = EmailMessage()
    message['From'], message['To'], message['Subject'] = profile['email'], to, subject
    message.set_content(body, cte=cte)
    return message


def write_draft(profile, to, subject, body, ref, label):
    # A draft is written as plain text, with none of the quoted-printable "=" line breaks that some mail programs
    # misread, showing "eras=re" for "erasure" (issue 53). Mail the tool sends itself is still encoded for the wire.
    storage.outbox(ref + '-' + label + '.eml').write_bytes(bytes(make_email(profile, to, subject, body, '8bit')))
    return str(storage.outbox(ref + '-' + label + '.eml'))


def smtp_connect_config(profile, host_override='', port_override=None, tls_mode=''):
    """FOSSEverything: Resolve SMTP host, port, and implicit SSL vs STARTTLS (465 SSL vs 587 STARTTLS)."""
    host = str(host_override or '').strip() or smtp_host(profile)
    port_raw = port_override or os.environ.get('FDB_SMTP_PORT') or (465 if str(tls_mode).lower() == 'ssl' else 587)
    port = int(port_raw)
    mode = str(tls_mode or '').strip().lower()
    if mode in ('ssl', 'smtps'):
        implicit = True
    elif mode == 'starttls':
        implicit = False
    else:
        implicit = port == 465 or os.environ.get('FDB_SMTP_SSL') == '1'
    return host, port, implicit


def open_smtp_client(profile, password=None, host_override='', port_override=None, tls_mode='', factory=None):
    """Open an authenticated TLS SMTP client cleanly without transmitting any email."""
    check_sign_in(profile)
    host, port, implicit = smtp_connect_config(profile, host_override, port_override, tls_mode)
    if not host:
        raise errors.Oops('This tool does not know the sending server for ' + (addresses.email_domain(profile['email']) or 'your address') + '. Enter your provider\'s SMTP server manually.')
    context = ssl.create_default_context()
    if factory:
        server = factory(host, port, implicit, context)
    else:
        server = (smtplib.SMTP_SSL(host, port, local_hostname='localhost', timeout=30, context=context) if implicit
                  else smtplib.SMTP(host, port, local_hostname='localhost', timeout=30))
    if not implicit and hasattr(server, 'starttls'):
        server.starttls(context=context)
    server.login(os.environ.get('FDB_SMTP_USER') or profile['email'], password or os.environ.get('FDB_SMTP_PASS') or '')
    return server


def test_smtp_connection(profile, password, host_override='', port_override=None, tls_mode='', factory=None):
    """Log into the configured SMTP server over TLS/STARTTLS and disconnect immediately without sending mail."""
    host, port, implicit = smtp_connect_config(profile, host_override, port_override, tls_mode)
    with open_smtp_client(profile, password=password, host_override=host_override, port_override=port_override, tls_mode=tls_mode, factory=factory) as server:
        if hasattr(server, 'noop'):
            server.noop()
    return {'ok': True, 'host': host, 'port': port, 'tls': 'SSL/TLS' if implicit else 'STARTTLS'}


def _wait_step(delay, should_pause=None, should_cancel=None):
    """Wait between sends in small slices so Pause/Resume/Cancel respond promptly."""
    if should_pause is None and should_cancel is None:
        if delay > 0:
            time.sleep(delay)
        return False
    remaining = max(0.0, float(delay))
    while remaining > 0 or (should_pause and should_pause()):
        if should_cancel and should_cancel():
            return True
        if should_pause and should_pause():
            time.sleep(0.15)
            continue
        chunk = min(0.15, remaining)
        time.sleep(chunk)
        remaining -= chunk
    return bool(should_cancel and should_cancel())


def smtp_send(profile, items, password=None, sent=lambda item, bounced=False: None, host_override='', port_override=None, tls_mode='', delay_seconds=2.0, should_pause=None, should_cancel=None, on_progress=None):
    """Send through your own mailbox. The password is read from the environment or asked for, and never saved.
    The connection is encrypted and the server's identity is checked before the password is given.
    `sent` is called after each email the server accepts, so a failure half way never causes a second copy,
    and with bounced=True for one whose address the server says does not exist; the rest still go."""
    host, port, implicit = smtp_connect_config(profile, host_override, port_override, tls_mode)
    if not host:
        raise errors.Oops('This tool does not know the sending server for ' + (addresses.email_domain(profile['email']) or 'your address') + '. Your provider\'s help pages list it (search its name and "SMTP server"). '
                   'Type it when "send" asks, or set FDB_SMTP_HOST to it. No server or app password? Use the send page instead; it needs nothing.')
    if not host_override:
        check_sign_in(profile)
    delay = max(0.0, float(delay_seconds if delay_seconds is not None else 2.0))
    context = ssl.create_default_context()  # 465 is encrypted from the first byte (SMTPS); 587 upgrades with STARTTLS
    def _connect():
        srv = (smtplib.SMTP_SSL(host, port, local_hostname='localhost', timeout=60, context=context) if implicit
               else smtplib.SMTP(host, port, local_hostname='localhost', timeout=60))  # your computer's name is never given; outlook.com also refuses some names
        if not implicit:
            srv.starttls(context=context)
        srv.login(os.environ.get('FDB_SMTP_USER') or profile['email'], password or os.environ.get('FDB_SMTP_PASS') or '')
        return srv

    server = _connect()
    try:
        for number, item in enumerate(items):
            if _wait_step(delay if number else 0.0, should_pause=should_pause, should_cancel=should_cancel):
                break
            if on_progress:
                on_progress(number, len(items), item)
            message = make_email(profile, item['to'], item['subject'], item['body'])
            # A mail app adds these to a draft; sent from here they are ours to add. Without them mail is spam or refused.
            # The Message-ID uses the sender's own domain, so the computer's name is never given.
            message['Date'], message['Message-ID'] = email.utils.formatdate(), email.utils.make_msgid(domain=profile['email'].rsplit('@', 1)[-1])
            for attempt in range(2):
                try:
                    server.send_message(message)
                    sent(dict(item, message_id=message['Message-ID']))  # a true bounce carries this ID back; see inbound.believed_bounce
                    break
                except smtplib.SMTPRecipientsRefused:
                    sent(item, bounced=True)
                    break
                except smtplib.SMTPServerDisconnected:
                    if attempt == 0:
                        try:
                            server.quit()
                        except Exception:
                            pass
                        server = _connect()
                        continue
                    raise
    finally:
        try:
            server.quit()
        except Exception:
            pass


def explain(problem):
    return 'Your email provider refused that password. It wants an app password, not your normal one. ' + SMTP_HELP if isinstance(problem, smtplib.SMTPAuthenticationError) else 'That did not work: ' + str(problem)
