"""What a broker's web form would take from you, read before you fill it in. Fills in nothing."""

import base64
import html
import html.parser
import json
import re
import urllib.error
import urllib.parse
import urllib.request

from . import VERSION, addresses, clock, errors, person, records  # FOSSEverything: person for safe mapped prefill previews


# Companies that run privacy request forms for many brokers. A link in a broker's reply is kept, and a form page is
# read, only when it is on the broker's own domain or on one of these. Anything else (a click tracker, a link
# shortener, a stranger's site) is left alone.
FORM_HOSTS = ('onetrust.com', 'dporganizer.com', 'datagrail.io', 'ketch.com', 'transcend.io', 'securiti.ai', 'truyo.com', 'osano.com', 'trustarc.com')
GOOGLE_FORMS = re.compile(r'https://docs\.google\.com/forms/', re.IGNORECASE)
GOOGLE_FORM_ID = re.compile(r'https://docs\.google\.com/forms/d/(?:e/)?([A-Za-z0-9_-]{10,})', re.IGNORECASE)

# What a field asks for, read from its label. The first match wins, so "Email address" is an email, not an address.
ASKS = [
    ('identity document', r'\b(?:government|passport|driver.?s?.licen[cs]e|national.?id|identity (?:document|card|number)|photo id|id (?:card|document|file)|social security|ssn|uniqueid|sin|in?dentification)\b|nationalid'),
    ('photo of you', r'\b(?:photo|photograph|selfie|picture|image of your face)\b'),
    ('date of birth', r'\b(?:(?:date|year) of birth|birth ?(?:date|year)|birthday|dob)\b|dateofbirth'),
    ('email', r'e-?mail'),
    ('phone number', r'\b(?:phone|telephone|mobile|cell)\b|phonenumber'),
    ('postal code', r'\b(?:zip|postal(?! address)|post ?code)\b'),
    ('street address', r'\b(?:address|street)\b'),
    ('name', r'\bname\b|firstname|lastname'),
    ('city', r'\b(?:city|town|locality)\b'),
    ('region', r'\b(?:(?<!please )state(?! (?:the|what|which|why|your|any))|province|region|territor(?:y|ies)|county)\b'),  # "please state what..." is a verb
    ('country', r'\bcountry\b'),
]
# What every letter already gives a broker. A form asking for anything else is asking for more than it needs to find you.
LETTER_GIVES = {'name', 'email', 'city', 'region', 'country'}
FORM_CHOICES = ('Multiselect', 'Select', 'TextBlock')


def asks_for(label, kind=''):
    """What a question wants from you. A list to pick from only counts when it asks where you live, or for a document or photo."""
    text = ' '.join(str(label).lower().split())
    what = next((what for what, pattern in ASKS if re.search(pattern, text)), '')
    if kind == 'File':
        return what if what in ('identity document', 'photo of you') else 'file upload'
    return what if kind not in FORM_CHOICES or what in ('identity document', 'photo of you', 'region', 'country') else ''


def registered_domain(host):
    parts = str(host).lower().strip('.').split('.')
    return '.'.join(parts[-3:] if len(parts) > 2 and len(parts[-1]) == 2 and parts[-2] in ('co', 'com', 'org', 'net', 'gov', 'ac') else parts[-2:])


def google_form(url):
    """Which Google Form a link opens, or nothing."""
    found = GOOGLE_FORM_ID.match(str(url or '').strip())
    return found.group(1) if found else ''


def their_domains(broker):
    """The broker's own domains: its mail domain and the sites in its record. A Google Form in its record does not make
    all of google.com theirs."""
    sites = [addresses.web_address(broker.get(k)) for k in ('website', 'rights_url')]
    return ({registered_domain(addresses.email_domain(broker.get('email')))} | {registered_domain(urllib.parse.urlsplit(site).hostname or '') for site in sites if not GOOGLE_FORMS.match(site)}) - {''}


def form_host_allowed(url, broker, vouched=''):
    """A form page we may read: https, and on the broker's own domain or a known privacy form service. Anyone can make
    a Google Form, so one counts only when it is the very form the broker's record names, or the one `vouched` for:
    where their own site sent us, or a form the person gave us to read themselves."""
    parsed = urllib.parse.urlsplit(str(url))
    host = (parsed.hostname or '').lower()
    if parsed.scheme != 'https' or not host:
        return False
    if GOOGLE_FORMS.match(url):
        return bool(google_form(url)) and google_form(url) in {google_form(broker.get(k)) for k in ('rights_url', 'website')} | {google_form(vouched)}
    return registered_domain(host) in their_domains(broker) or any(host == h or host.endswith('.' + h) for h in FORM_HOSTS)


def strangers_forms(text, broker):
    """Google Forms a reply links to that are not the broker's own, as far as anyone can tell: set aside, and named."""
    found = (url.rstrip('.,;:!?') for url in re.findall(r'https://[^\s"<>\'\])]+', html.unescape(str(text))))
    return sorted({url for url in found if GOOGLE_FORMS.match(url) and not form_host_allowed(url, broker)})


def form_link(text, broker, profile, ref=''):
    """The form a reply sends you to, if it names one we may read. A link carrying your email address or the request's
    reference was made for you alone, so it is never kept: following it would tell them you read their mail."""
    text = html.unescape(str(text))
    mine = [v.strip().lower() for v in ','.join(filter(None, (profile.get('email'), profile.get('email2'), ref))).split(',') if v.strip()]
    best, score = '', -1
    for found in re.finditer(r'https://[^\s"<>\'\])]+', text):
        url = found.group(0).rstrip('.,;:!?')
        if not form_host_allowed(url, broker) or any(v in urllib.parse.unquote(url).lower() for v in mine):
            continue
        before = text[max(0, found.start() - 120):found.start()].lower()
        points = 3 * bool(re.search(r'delet|eras', before)) + bool(re.search(r'form|portal|request|privacy', before + url.lower())) - bool(re.search(r'opt.?out|unsubscribe', before))
        if points > score:
            best, score = url, points
    return best


class StayOnTheirSite(urllib.request.HTTPRedirectHandler):
    """Every hop of a redirect is checked before it is asked for, not only the page it ends on."""

    def __init__(self, broker):
        self.broker = broker

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        sent_by_them = registered_domain(urllib.parse.urlsplit(req.full_url).hostname or '') in their_domains(self.broker)  # their own site vouches for a Google Form
        if not form_host_allowed(newurl, self.broker, newurl if sent_by_them else ''):  # refused before it is asked for: no request ever reaches it
            where = urllib.parse.urlsplit(newurl)
            raise errors.Oops('Their page sent me on to ' + where.scheme + '://' + (where.hostname or '') + ', which is not ' + self.broker['name'] + '\'s own https site or a privacy form service, so I stopped.')
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def read_page(url, broker, vouched=''):
    """Fetch one form page, the way a browser asks for it, but with no cookies and nothing about you. A redirect is
    followed only while every hop stays on the broker's domain or the form services."""
    if not form_host_allowed(url, broker, vouched):
        raise errors.Oops('That page is not on ' + broker['name'] + '\'s own website or a privacy form service, so it is not read.')
    asked = urllib.request.Request(url, headers={'User-Agent': 'fuck_data_brokers/' + VERSION + ' (reads what a privacy form asks for)', 'Accept': 'text/html,*/*'})
    with urllib.request.build_opener(StayOnTheirSite(broker)).open(asked, timeout=30) as response:  # nosec B310
        return response.read(8 * 1024 * 1024).decode('utf-8', 'replace')


def onetrust_fields(page):
    """OneTrust forms carry their whole setup in the page: every question, whether it is required, the rules that show
    it, and the checks after you submit."""
    found = re.search(r'<script id="dsar-components-state" type="application/json">(.*?)</script>', page, re.DOTALL)
    if not found:
        return None
    raw = found.group(1)
    for coded, plain in (('&q;', '"'), ('&s;', "'"), ('&l;', '<'), ('&g;', '>'), ('&a;', '&')):
        raw = raw.replace(coded, plain)
    body = next((v.get('body') for k, v in json.loads(raw).items() if '/webform/' in k and isinstance(v, dict)), None)
    if not isinstance(body, dict):
        return None
    words = next((body.get('formTranslations', {}).get(code) for code in ('en-us', 'en') if body.get('formTranslations', {}).get(code)), {})
    deletion = {t['fieldName'] for t in body.get('requestTypes', []) if t.get('isSelected') and re.search(r'delet|eras', str(words.get(t['fieldName'], '')), re.IGNORECASE)}
    fields = []
    for field in body.get('formFields', []):
        if not field.get('isSelected') or field.get('isHidden') or field.get('inputType') == 'TextBlock':
            continue
        required = 'yes' if field.get('isRequired') else 'no'
        if required == 'yes' and field.get('hasVisibilityRule'):
            rules = (field.get('visibilityRules') or {}).get('rules') or []
            conditions = [c for rule in rules for c in rule.get('ruleConditions', [])]
            if rules and all(c.get('selectedField') == 'requestTypes' for c in conditions) and all(a.get('action') == 'SHOW_QUESTION' for rule in rules for a in rule.get('actions', [])):
                if not any(s.get('valueToCompareWith') in deletion for c in conditions for s in c.get('ruleSubConditions', [])):
                    continue  # shown only for other kinds of request, never for a deletion
            else:
                required = 'sometimes'
        fields.append({'label': str(words.get(field.get('fieldKey')) or field.get('fieldKey'))[:120], 'type': field.get('inputType', ''), 'required': required, 'field_key': str(field.get('fieldKey') or '')})
    checks = body.get('idVerification') or {}
    if any(s.get('fieldName') == 'AttachmentSubmission' and s.get('value') for s in body.get('formSettingInputs', [])):
        fields.append({'label': 'Attach a file', 'type': 'File', 'required': 'no'})
    # FOSSEverything: record OneTrust CAPTCHA gate flag without touching or bypassing it.
    ot_captcha = bool(body.get('captchaEnabled') or checks.get('EnableCaptcha') or 'recaptcha' in page.lower() or 'hcaptcha' in page.lower() or 'cf-turnstile' in page.lower())
    return {'made_with': 'OneTrust', 'fields': fields, 'email_check': bool(checks.get('EmailVerification')), 'phone_check': bool(checks.get('EnablePhoneNumberVerification')),
            'id_check': bool(checks.get('IdVerificationEnabled')) and 'NoVerificationApplied' not in (checks.get('DefaultIdVerification') or []),
            'captcha_detected': ot_captcha}


def google_form_fields(page):
    """A Google Form lists its questions in the page. Questions after the first section may be skipped, depending on
    the answers, so there they count as asked only sometimes."""
    found = re.search(r'FB_PUBLIC_LOAD_DATA_\s*=\s*(\[.*?\]);\s*</script>', page, re.DOTALL)
    if not found:
        return None
    fields, section = [], 0
    for item in json.loads(found.group(1))[1][1] or []:
        if item[3] == 8:
            section += 1
        if item[3] in (6, 8, 11, 12) or len(item) < 5 or not item[4]:
            continue
        required = bool(item[4][0][2]) if len(item[4][0]) > 2 else False
        entry_val = str(item[4][0][0]) if item[4] and item[4][0] else ''
        gf_sel = f'input[name="entry.{entry_val}"], textarea[name="entry.{entry_val}"]' if entry_val else ''
        fields.append({'label': ' '.join(str(item[1] or '').split())[:120], 'type': 'File' if item[3] == 13 else 'Select' if item[3] in (2, 3, 4, 5, 7) else 'Text',
                       'required': ('sometimes' if section else 'yes') if required else 'no', 'entry_id': entry_val, 'selector': gf_sel})
    return {'made_with': 'Google Forms', 'fields': fields, 'email_check': False, 'phone_check': False, 'id_check': False, 'captcha_detected': False}


class FormReader(html.parser.HTMLParser):
    """The questions of a plain web form: each input, box and list, its label, and whether it must be filled."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.labels, self.controls, self.label, self.waiting, self.form, self.musts, self.searches = {}, [], None, '', 0, {}, set()

    def handle_starttag(self, tag, attrs):
        a = {k: v or '' for k, v in attrs}
        kind = a.get('type', '').lower()
        if tag == 'form':
            self.form, self.waiting = self.form + 1, ''
            if re.search(r'(?<![a-z])search', ' '.join(a.get(k, '') for k in ('action', 'role', 'id', 'class')), re.IGNORECASE):  # not "research"
                self.searches.add(self.form)
        elif tag == 'label':
            self.label = {'for': a.get('for', ''), 'text': [], 'controls': []}
        elif tag == 'span' and 'required' in a.get('class', '') and self.label is not None:
            self.label['text'].append('*')
        elif tag == 'input' and kind == 'hidden' and a.get('name', '').lower() == 'required':
            # Mail-a-form scripts list the fields that must be filled in a hidden box.
            self.musts.setdefault(self.form, set()).update(n.strip().lower() for n in a.get('value', '').split(',') if n.strip())
        elif tag in ('input', 'select', 'textarea') and kind not in ('hidden', 'submit', 'button', 'reset', 'image', 'search'):
            control = {**a, 'tag': tag, 'form': self.form, 'label': ''}
            if self.label is not None:
                self.label['controls'].append(control)
            elif kind not in ('radio', 'checkbox'):
                control['label'] = self.waiting  # <label>Name</label><input>: the label just before it, if any
            self.waiting = ''
            self.controls.append(control)

    def handle_data(self, data):
        if self.label is not None:
            self.label['text'].append(data)

    def handle_endtag(self, tag):
        if tag == 'label' and self.label is not None:
            text = ' '.join(''.join(self.label['text']).split())
            if self.label['for']:
                self.labels[self.label['for']] = text
            elif self.label['controls']:
                for control in self.label['controls']:
                    control['label'] = text
            else:
                self.waiting = text
            self.label = None


def field_name(name):
    """A field's name as the site knows it; some hide it in base64 to put off robots."""
    try:
        plain = base64.b64decode(name, validate=True).decode('ascii')
    except (ValueError, UnicodeDecodeError):
        return name
    return plain if re.fullmatch(r'[A-Za-z][A-Za-z0-9_]*', plain) else name


def html_form_fields(page):
    reader = FormReader()
    reader.feed(page)
    forms = {}
    for control in reader.controls:
        if control.get('type', '').lower() in ('radio', 'checkbox') or control['form'] in reader.searches:
            continue
        label = reader.labels.get(control.get('id', '')) or control['label'] or control.get('aria-label') or control.get('placeholder') or ''
        forms.setdefault(control['form'], []).append((label, control))
    for number, controls in list(forms.items()):
        labels = [label for label, _ in controls if label]
        if labels and all(re.search(r'\bsearch\b|what can we help you find', label, re.IGNORECASE) for label in labels):
            del forms[number]  # the site's search box is not a privacy form
    if not forms:
        return None
    # The privacy form is the one with the most labelled questions, not the site's search box.
    number, controls = max(forms.items(), key=lambda item: (sum(1 for label, _ in item[1] if label), len(item[1])))
    labelled = any(label for label, _ in controls)
    musts, fields, seen = reader.musts.get(number, set()), [], set()
    for label, control in controls:
        marked = 'required' in control or control.get('aria-required') == 'true' or field_name(control.get('name', '')).lower() in musts
        if labelled and not label and not marked:
            continue  # a box nobody can see the question for, and nobody must fill, is a trap for robots
        label = label or control.get('name', '')
        name = control.get('name') or label
        if not label or name in seen:
            continue
        seen.add(name)
        required = marked or '*' in label or '(required)' in label.lower()
        tag_name = control.get('tag', 'input')
        selector = (
            f'#{control["id"]}' if control.get('id')
            else f'{tag_name}[name="{control["name"]}"]' if control.get('name')
            else ''
        )
        fields.append({'label': label.replace('*', '').replace('(Required)', '').strip()[:120], 'type': 'File' if control.get('type', '').lower() == 'file' else ('Select' if tag_name == 'select' else 'Text'), 'required': 'yes' if required else 'no', 'selector': selector, 'name_attr': control.get('name', '')})
    return {'made_with': 'a plain web form', 'fields': fields, 'email_check': False, 'phone_check': False, 'id_check': False, 'captcha_detected': detect_captcha(page)} if fields else None


def check_form(url, broker, read=None):
    """Read their form and say what it would take from you, compared with what your letter already gave them.
    Nothing is filled in or sent; the page is only read."""
    page = (read or read_page)(url, broker)
    try:
        form = onetrust_fields(page) or google_form_fields(page) or html_form_fields(page)
    except (LookupError, TypeError, AttributeError, ValueError):  # a page shaped unlike any we know is unknown, not a crash
        form = None
    if not form:
        return {'url': url, 'made_with': 'unknown', 'fields': [], 'needs': [], 'may_need': [], 'optional': [], 'checked': clock.day(clock.now()),
                'meaning': 'Their form is built by scripts as it opens, so its questions cannot be read from here. Open it and look before you type anything.'}
    for field in form['fields']:
        field['asks'] = asks_for(field['label'], field['type'])
        if field['required'] == 'yes' and re.search(r'\bagent\b|authori[sz]|on (?:someone|somebody)(?: else)?.s behalf|behalf of', field['label'], re.IGNORECASE):
            field['required'] = 'sometimes'  # asked of someone acting for you, not of you
    beyond = lambda level: sorted({f['asks'] for f in form['fields'] if f['required'] == level and f['asks'] and f['asks'] not in LETTER_GIVES})
    needs, may_need = beyond('yes'), [a for a in beyond('sometimes') if a not in beyond('yes')]
    optional = [a for a in beyond('no') if a not in needs + may_need]
    if form['id_check']:
        needs = sorted(set(needs) | {'identity document'})
    words = ['Made with ' + form['made_with'] + '.']
    if needs:
        words.append('It insists on: ' + ', '.join(needs) + '. Your letter did not give them ' + ('that' if len(needs) == 1 else 'those') + '. ' +
                     ('A document or a photo of you is a wall: click "Form demands ID" for this request instead. ' if 'identity document' in needs or 'photo of you' in needs else '') +
                     'You can leave it: your request by email stands.')
    else:
        words.append('It needs nothing your letter did not already give them.')
    if may_need:
        words.append('Depending on your answers it may also ask for: ' + ', '.join(may_need) + '.')
    if optional:
        words.append('Leave these empty, they are optional: ' + ', '.join(optional) + '.')
    words += ['It sends a link to your email to confirm.'] * form['email_check'] + ['It wants to confirm your phone number.'] * form['phone_check']
    return {'url': url, 'made_with': form['made_with'], 'fields': form['fields'], 'needs': needs, 'may_need': may_need, 'optional': optional,
            'email_check': form['email_check'], 'phone_check': form['phone_check'], 'checked': clock.day(clock.now()), 'meaning': ' '.join(words)}


def request_form(state, request):
    """The form for this request: the one their reply named, or their privacy page."""
    return request.get('form_url') or addresses.form_url(state['brokers'][request['broker']])


def form_check(state, ref, url=''):
    """Read the form for a request (or another page of the same broker's that you give) and keep what it asks for with the request."""
    request = state['requests'].get(str(ref or '').strip())
    if not request:
        raise errors.Oops('No request with reference ' + str(ref) + '.')
    broker = state['brokers'][request['broker']]
    given = str(url or '').strip()  # a Google Form the person gives is read for them; reading it does not make it the broker's
    url = given or request_form(state, request)
    if not url:
        raise errors.Oops(broker['name'] + ' has no form page on record. Give its address.')
    try:
        found = check_form(url, broker, read=lambda page, whose: read_page(page, whose, given))
    except (urllib.error.URLError, OSError, ValueError) as problem:
        raise errors.Oops('Their form could not be read: ' + (str(getattr(problem, 'reason', '') or problem) or type(problem).__name__)[:160]) from None
    if GOOGLE_FORMS.match(url) and not form_host_allowed(url, broker):
        found['meaning'] = ('This Google Form is not the one in ' + broker['name'] + '\'s record, and anyone can make one: fill it in only if you know it is theirs. ') + found['meaning']
    request['form_check'] = {k: found[k] for k in ('url', 'made_with', 'needs', 'may_need', 'optional', 'checked', 'meaning')}
    records.log(request, 'Form read: ' + (', '.join(found['needs']) or 'nothing') + ' beyond what the letter gave.')
    return {'ref': request['ref'], 'broker': broker['name'], **found}


# FOSSEverything: deterministic CAPTCHA detection and confidence-gated per-form field mapping.
CAPTCHA_MARKERS = re.compile(
    r'g-recaptcha|recaptcha/api\.js|h-captcha|hcaptcha\.com|cf-turnstile|challenges\.cloudflare\.com|data-sitekey|arkoselabs|funcaptcha|geetest|bot-?challenge',
    re.IGNORECASE,
)


def detect_captcha(page):
    """Detect whether HTML includes any CAPTCHA / anti-bot challenge so automated fill stops cleanly."""
    return bool(CAPTCHA_MARKERS.search(str(page or '')))


def _asks_extended(label, kind=''):
    base = asks_for(label, kind)
    if base:
        return base
    low = ' '.join(str(label or '').lower().split())
    if re.search(r'\b(first ?name|given ?name)\b', low):
        return 'first_name'
    if re.search(r'\b(last ?name|family ?name|surname)\b', low):
        return 'last_name'
    if re.search(r'\b(details|comments?|message|description|request ?details|reason|notes?)\b', low):
        return 'request_text'
    return ''


def _profile_field_values(profile, request_text=''):
    names = person.included_names(profile) if profile else []
    full_name = str(names[0]['value']) if names else ''
    name_parts = full_name.split(None, 1)
    first_name = name_parts[0] if name_parts else ''
    last_name = name_parts[1] if len(name_parts) > 1 else ''
    search_emails = person.lookup_emails(profile) if profile else []
    locs = person.included_locations(profile) if profile else []
    loc = locs[0] if locs else {}
    phones = person.included_phones(profile) if profile else []
    streets = person.included_street_addresses(profile) if profile else []
    street_mode = str((profile or {}).get('street_mode') or ('always' if (profile or {}).get('include_street_address') else 'never')).lower()
    dob_mode = str((profile or {}).get('dob_mode') or ('always' if (profile or {}).get('include_date_of_birth') else 'never')).lower()
    street_val = (streets[0] if streets else str((profile or {}).get('street_address') or '')) if street_mode != 'never' else ''
    dob_val = str((profile or {}).get('date_of_birth') or '') if dob_mode != 'never' else ''
    return {
        'name': full_name,
        'first_name': first_name,
        'last_name': last_name,
        'email': search_emails[0] if search_emails else '',
        'city': str(loc.get('city') or ''),
        'region': str(loc.get('region') or ''),
        'country': str(loc.get('country') or ''),
        'phone number': phones[0] if phones else '',
        'street address': street_val,
        'date of birth': dob_val,
        'request_text': str(request_text or ''),
    }


def analyze_and_map_form(url, broker, profile, request_text='', read=None):
    """Inspect a broker web form once, check CAPTCHA/ID gates, and decide whether 100% deterministic fill is safe."""
    page = (read or read_page)(url, broker)
    captcha = detect_captcha(page)
    try:
        parsed = onetrust_fields(page) or google_form_fields(page) or html_form_fields(page)
    except (LookupError, TypeError, AttributeError, ValueError):
        parsed = None
    if not parsed:
        return {
            'url': url,
            'made_with': 'unknown',
            'captcha_detected': captcha,
            'id_check': False,
            'auto_fill_ready': False,
            'confidence_pct': 0,
            'blocking_reasons': ['Dynamic script-built form or unknown structure; open manually with Guided Copy buttons.'],
            'field_mappings': [],
            'google_prefill_url': '',
            'checked': clock.day(clock.now()),
            'meaning': 'Their form could not be inspected cleanly from static HTML; open and complete manually.',
        }

    captcha = bool(captcha or parsed.get('captcha_detected'))
    id_check = bool(parsed.get('id_check'))
    values = _profile_field_values(profile or {}, request_text=request_text)
    blocking = []
    if captcha:
        blocking.append('CAPTCHA or anti-bot verification detected; automated fill and submission are blocked.')
    if id_check:
        blocking.append('Form requests identity document verification; use "Form Demands ID" instead of uploading ID.')
    if parsed.get('email_check'):
        blocking.append('Form requires clicking a confirmation link sent to your email after submission.')
    if parsed.get('phone_check'):
        blocking.append('Form requires phone SMS verification.')

    mappings = []
    for field in parsed.get('fields', []):
        asks = _asks_extended(field.get('label', ''), field.get('type', ''))
        req_flag = field.get('required', 'no')
        mapped_val = ''
        if field.get('type') not in ('File', 'Select', 'Multiselect') and asks in values:
            mapped_val = values[asks]
        selector = str(field.get('selector') or field.get('entry_id') or field.get('field_key') or '')
        can_target = bool(selector) if parsed['made_with'] in ('a plain web form', 'Google Forms') else False
        is_mapped = bool(mapped_val and can_target)
        mappings.append({
            'label': field.get('label', ''),
            'type': field.get('type', 'Text'),
            'required': req_flag,
            'asks': asks,
            'selector': selector,
            'entry_id': str(field.get('entry_id') or ''),
            'mapped_value': mapped_val,
            'mapped': is_mapped,
        })
        if req_flag == 'yes':
            if field.get('type') in ('Select', 'Multiselect'):
                blocking.append(f"Required dropdown requires manual selection: {field.get('label', '')}")
            elif field.get('type') == 'File':
                blocking.append(f"Required file upload cannot be automated safely: {field.get('label', '')}")
            elif not mapped_val:
                if asks == 'email' and not values.get('email') and (profile or {}).get('email'):
                    blocking.append('Required email field has no search email selected (burner reply-only emails are never disclosed).')
                else:
                    blocking.append(f"Missing required identifier value for '{field.get('label', '')}'.")
            elif not can_target:
                blocking.append(f"Field '{field.get('label', '')}' has no deterministic target selector on this form engine.")

    if not any(m['mapped'] for m in mappings) and 'No mappable fields found.' not in blocking:
        blocking.append('No deterministically targetable fields were mapped on this form.')

    if parsed['made_with'] == 'OneTrust':
        blocking.append('OneTrust DSAR apps render client-side Shadow/SPA inputs; open with 1-click Copy Runner instead of blind submit.')

    dedup_blocking = list(dict.fromkeys(blocking))
    auto_ready = (
        not captcha
        and not id_check
        and parsed['made_with'] in ('a plain web form', 'Google Forms')
        and all(
            (m['required'] != 'yes') or m['mapped']
            for m in mappings
        )
        and any(m['mapped'] for m in mappings)
        and not any(r.startswith(('Required ', 'Missing ', 'Field ', 'CAPTCHA', 'Form requests')) for r in dedup_blocking)
    )

    google_prefill = ''
    if parsed['made_with'] == 'Google Forms' and auto_ready:
        params = [(f"entry.{m['entry_id']}", m['mapped_value']) for m in mappings if m['mapped'] and m['entry_id']]
        if params:
            base = url.split('#', 1)[0]
            sep = '&' if '?' in base else '?'
            google_prefill = f"{base}{sep}usp=pp_url&{urllib.parse.urlencode(params)}"

    base_summary = check_form(url, broker, read=lambda _u, _b: page)
    return {
        **base_summary,
        'captcha_detected': captcha,
        'id_check': id_check,
        'auto_fill_ready': auto_ready,
        'confidence_pct': 100 if auto_ready else 0,
        'blocking_reasons': dedup_blocking,
        'field_mappings': mappings,
        'google_prefill_url': google_prefill,
    }
