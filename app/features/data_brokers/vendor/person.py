"""You: the details a letter carries, and free official steps for where you live."""

import datetime
import re

from . import errors, laws


# FOSSEverything: Phase 2 multi-identifier list normalization & validation with backward compatibility.
EMAIL_RE = re.compile(r'[^@\s]+@[^@\s]+\.[^@\s]+')
_US_STATES = {
    'alabama': 'AL', 'alaska': 'AK', 'arizona': 'AZ', 'arkansas': 'AR', 'california': 'CA',
    'colorado': 'CO', 'connecticut': 'CT', 'delaware': 'DE', 'district of columbia': 'DC', 'florida': 'FL',
    'georgia': 'GA', 'hawaii': 'HI', 'idaho': 'ID', 'illinois': 'IL', 'indiana': 'IN', 'iowa': 'IA',
    'kansas': 'KS', 'kentucky': 'KY', 'louisiana': 'LA', 'maine': 'ME', 'maryland': 'MD',
    'massachusetts': 'MA', 'michigan': 'MI', 'minnesota': 'MN', 'mississippi': 'MS', 'missouri': 'MO',
    'montana': 'MT', 'nebraska': 'NE', 'nevada': 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ',
    'new mexico': 'NM', 'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', 'ohio': 'OH',
    'oklahoma': 'OK', 'oregon': 'OR', 'pennsylvania': 'PA', 'puerto rico': 'PR', 'rhode island': 'RI',
    'south carolina': 'SC', 'south dakota': 'SD', 'tennessee': 'TN', 'texas': 'TX', 'utah': 'UT',
    'vermont': 'VT', 'virginia': 'VA', 'washington': 'WA', 'west virginia': 'WV', 'wisconsin': 'WI',
    'wyoming': 'WY',
}
_CA_PROVINCES = {
    'alberta': 'AB', 'british columbia': 'BC', 'manitoba': 'MB', 'new brunswick': 'NB',
    'newfoundland and labrador': 'NL', 'northwest territories': 'NT', 'nova scotia': 'NS',
    'nunavut': 'NU', 'ontario': 'ON', 'prince edward island': 'PE', 'quebec': 'QC',
    'saskatchewan': 'SK', 'yukon': 'YT',
}
_COUNTRY_CODES = {
    'us': 'US', 'usa': 'US', 'u.s.': 'US', 'u.s.a.': 'US', 'united states': 'US', 'united states of america': 'US',
    'ca': 'CA', 'canada': 'CA', 'uk': 'GB', 'gb': 'GB', 'united kingdom': 'GB', 'great britain': 'GB',
    'au': 'AU', 'australia': 'AU', 'ch': 'CH', 'switzerland': 'CH', 'de': 'DE', 'germany': 'DE',
    'fr': 'FR', 'france': 'FR', 'br': 'BR', 'brazil': 'BR', 'mx': 'MX', 'mexico': 'MX',
    'jp': 'JP', 'japan': 'JP', 'in': 'IN', 'india': 'IN',
}


def _clean_text(value):
    return ' '.join(str(value or '').split())


def normalize_country(value):
    cleaned = _clean_text(value)
    if not cleaned:
        return ''
    mapped = _COUNTRY_CODES.get(cleaned.lower())
    if mapped:
        return mapped
    if len(cleaned) == 2 and cleaned.isalpha():
        return cleaned.upper()
    return cleaned


def normalize_region(value, country=''):
    cleaned = _clean_text(value)
    if not cleaned:
        return ''
    low = cleaned.lower()
    c_code = normalize_country(country)
    if low in _US_STATES:
        return _US_STATES[low]
    if low in _CA_PROVINCES:
        return _CA_PROVINCES[low]
    if len(cleaned) == 2 and cleaned.isalpha():
        return cleaned.upper()
    if c_code == 'US' and low in _US_STATES.values():
        return cleaned.upper()
    return cleaned


def normalize_phone(value, strict=False):
    raw = str(value or '').strip()
    if not raw:
        return ''
    if any(ch.isalpha() for ch in raw):
        if strict:
            raise errors.Oops('Phone numbers cannot contain letters. Use a standard format like +1-555-234-5678 or (555) 234-5678.')
        return raw
    has_plus = raw.startswith('+')
    digits = ''.join(ch for ch in raw if ch.isdigit())
    if len(digits) == 10 and not has_plus:
        return f'+1-{digits[:3]}-{digits[3:6]}-{digits[6:]}'
    if len(digits) == 11 and digits.startswith('1'):
        return f'+1-{digits[1:4]}-{digits[4:7]}-{digits[7:]}'
    if has_plus and '-' in raw and 7 <= len(digits) <= 15:
        return re.sub(r'[^\d+-]+', '-', raw).strip('-')
    if 7 <= len(digits) <= 15:
        return ('+' + digits) if has_plus or len(digits) > 10 else f'{digits[:3]}-{digits[3:]}'
    if strict:
        raise errors.Oops(f'Invalid phone number "{raw}". Use 10 digits or +country format (e.g. +1-555-234-5678).')
    return raw


def normalize_dob(value, strict=False):
    raw = _clean_text(value)
    if not raw:
        return ''
    m_iso = re.fullmatch(r'(\d{4})[-/](\d{1,2})[-/](\d{1,2})', raw)
    m_us = re.fullmatch(r'(\d{1,2})[-/](\d{1,2})[-/](\d{4})', raw)
    y, mo, d = (int(m_iso.group(1)), int(m_iso.group(2)), int(m_iso.group(3))) if m_iso else (int(m_us.group(3)), int(m_us.group(1)), int(m_us.group(2))) if m_us else (0, 0, 0)
    if y:
        try:
            dt = datetime.date(y, mo, d)
            if datetime.date(1900, 1, 1) <= dt <= datetime.date.today():
                return dt.isoformat()
        except ValueError:
            pass
    if strict:
        raise errors.Oops(f'Invalid Date of Birth "{raw}". Use YYYY-MM-DD (e.g. 1990-05-14).')
    return raw


def normalize_profile(raw):
    """Normalize a legacy single-value or new multi-identifier profile dict cleanly without mutating caller data."""
    if not isinstance(raw, dict):
        return None
    names = []
    if isinstance(raw.get('names'), list):
        for item in raw['names']:
            if isinstance(item, dict):
                val = _clean_text(item.get('value'))
                kind = str(item.get('kind') or 'legal').strip().lower()
                if kind not in ('legal', 'alias', 'former'):
                    kind = 'alias'
                if val:
                    names.append({'value': val, 'kind': kind, 'include': item.get('include', True) is not False})
            elif isinstance(item, str) and _clean_text(item):
                names.append({'value': _clean_text(item), 'kind': 'legal' if not names else 'alias', 'include': True})
    if not names and _clean_text(raw.get('name')):
        names.append({'value': _clean_text(raw.get('name')), 'kind': 'legal', 'include': True})

    emails = []
    seen_emails = set()
    if isinstance(raw.get('emails'), list):
        for item in raw['emails']:
            if isinstance(item, dict):
                val = str(item.get('value') or '').strip()
                role = 'reply_only' if str(item.get('role') or '').strip().lower() in ('reply_only', 'burner') else 'search'
                inc = False if role == 'reply_only' else (item.get('include', True) is not False)
            elif isinstance(item, str):
                val, role, inc = item.strip(), 'search', True
            else:
                continue
            if val and val.lower() not in seen_emails:
                seen_emails.add(val.lower())
                emails.append({'value': val, 'role': role, 'include': inc})
    if not emails:
        p1 = str(raw.get('email') or '').strip()
        p2 = str(raw.get('email2') or '').strip()
        rep = raw.get('reply_only') is True
        if p1:
            seen_emails.add(p1.lower())
            emails.append({'value': p1, 'role': 'reply_only' if rep else 'search', 'include': not rep})
        if p2 and p2.lower() not in seen_emails:
            seen_emails.add(p2.lower())
            emails.append({'value': p2, 'role': 'search', 'include': True})

    locations = []
    if isinstance(raw.get('locations'), list):
        for item in raw['locations']:
            if isinstance(item, dict):
                co = normalize_country(item.get('country'))
                c = _clean_text(item.get('city'))
                r = normalize_region(item.get('region'), co)
                kind = 'past' if str(item.get('kind') or '').strip().lower() == 'past' else 'current'
                if c or r or co:
                    locations.append({'city': c, 'region': r, 'country': co, 'kind': kind, 'include': item.get('include', True) is not False})
    elif any(str(raw.get(k) or '').strip() for k in ('city', 'region', 'country')):
        co = normalize_country(raw.get('country'))
        locations.append({'city': _clean_text(raw.get('city')), 'region': normalize_region(raw.get('region'), co), 'country': co, 'kind': 'current', 'include': True})

    phones = []
    if isinstance(raw.get('phones'), list):
        for item in raw['phones']:
            if isinstance(item, dict):
                val = normalize_phone(item.get('value'), strict=False)
                if val:
                    phones.append({'value': val, 'include': item.get('include', True) is not False})
            elif isinstance(item, str) and item.strip():
                phones.append({'value': normalize_phone(item, strict=False), 'include': True})

    # FOSSEverything: support multiple street addresses and smart minimal-disclosure mode ('smart' | 'always' | 'never').
    street_addresses = []
    if isinstance(raw.get('street_addresses'), list):
        for item in raw['street_addresses']:
            if isinstance(item, dict):
                val = _clean_text(item.get('value'))
                if val:
                    street_addresses.append({'value': val, 'include': item.get('include', raw.get('include_street_address', True)) is not False})
            elif isinstance(item, str) and _clean_text(item):
                street_addresses.append({'value': _clean_text(item), 'include': raw.get('include_street_address', True) is not False})
    elif _clean_text(raw.get('street_address')):
        street_addresses.append({'value': _clean_text(raw.get('street_address')), 'include': raw.get('include_street_address', True) is not False})

    raw_street_mode = str(raw.get('street_mode') or '').strip().lower()
    if raw_street_mode in ('smart', 'always', 'never'):
        street_mode = raw_street_mode
    elif raw.get('include_street_address') is False:
        street_mode = 'never'
    elif raw.get('include_street_address') is True:
        street_mode = 'always'
    else:
        street_mode = 'smart'

    street_address = street_addresses[0]['value'] if street_addresses else ''
    include_street = (street_mode != 'never') and any(a['include'] for a in street_addresses) if street_addresses else (street_mode != 'never')

    date_of_birth = normalize_dob(raw.get('date_of_birth') or '', strict=False)
    raw_dob_mode = str(raw.get('dob_mode') or '').strip().lower()
    if raw_dob_mode in ('smart', 'always', 'never'):
        dob_mode = raw_dob_mode
    elif raw.get('include_date_of_birth') is False:
        dob_mode = 'never'
    elif raw.get('include_date_of_birth') is True:
        dob_mode = 'always'
    else:
        dob_mode = 'smart'
    include_dob = bool(date_of_birth) and dob_mode != 'never'
    place = str(raw.get('place') or 'us_other').strip() or 'us_other'

    primary_name = next((n['value'] for n in names if n['kind'] == 'legal'), names[0]['value'] if names else '')
    reply_addrs = [e['value'] for e in emails if e['role'] == 'reply_only']
    search_addrs = [e['value'] for e in emails if e['role'] != 'reply_only']
    primary_email = reply_addrs[0] if reply_addrs else (emails[0]['value'] if emails else '')
    secondary_email = search_addrs[0] if (reply_addrs and search_addrs) else (emails[1]['value'] if len(emails) > 1 and emails[1]['value'] != primary_email else '')
    loc0 = locations[0] if locations else {}

    out = {
        'name': primary_name,
        'email': primary_email,
        'city': loc0.get('city', ''),
        'region': loc0.get('region', ''),
        'country': loc0.get('country', ''),
        'place': place,
        'names': names,
        'emails': emails,
        'locations': locations,
        'phones': phones,
        'street_addresses': street_addresses,
        'street_address': street_address,
        'street_mode': street_mode,
        'include_street_address': include_street,
        'date_of_birth': date_of_birth,
        'dob_mode': dob_mode,
        'include_date_of_birth': include_dob,
    }
    if secondary_email:
        out['email2'] = secondary_email
    if reply_addrs:
        out['reply_only'] = True
    return out


def set_profile(state, name='', email='', city='', region='', country='', place='us_other', email2='', reply_only=False,
                names=None, emails=None, locations=None, phones=None, street_address='', include_street_address=None,
                street_addresses=None, street_mode='', date_of_birth='', include_date_of_birth=None, dob_mode=''):
    """reply_only: `email` is a mailbox made only for these requests, so no broker can hold it. Letters then list
    only `search` identifiers (never a `reply_only` address) and ask brokers not to add the reply address."""
    candidate = {
        'name': name,
        'email': email,
        'email2': email2,
        'reply_only': reply_only is True,
        'city': city,
        'region': region,
        'country': country,
        'place': place,
        'street_address': street_address,
        'street_mode': street_mode,
        'date_of_birth': date_of_birth,
        'dob_mode': dob_mode,
    }
    if include_street_address is not None:
        candidate['include_street_address'] = bool(include_street_address)
    if include_date_of_birth is not None:
        candidate['include_date_of_birth'] = bool(include_date_of_birth)
    if names is not None:
        candidate['names'] = names
    if emails is not None:
        candidate['emails'] = emails
    if locations is not None:
        candidate['locations'] = locations
    if phones is not None:
        for p in phones:
            raw_p = p.get('value') if isinstance(p, dict) else p
            if raw_p:
                normalize_phone(raw_p, strict=True)
        candidate['phones'] = phones
    if street_addresses is not None:
        candidate['street_addresses'] = street_addresses
    if date_of_birth:
        candidate['date_of_birth'] = normalize_dob(date_of_birth, strict=True)

    profile = normalize_profile(candidate)
    if not profile['names'] or not any(c.isalpha() for n in profile['names'] for c in n['value']):
        raise errors.Oops('Enter your full legal name as you use it.')
    for n in profile['names']:
        if n['kind'] in ('alias', 'former') and len(n['value'].split()) < 2:
            raise errors.Oops(f'Alias or former name "{n["value"]}" should be a full name (First and Last, e.g. "Sammy Doe"), not a single word.')
    if not profile['emails']:
        raise errors.Oops('That does not look like an email address.')
    for entry in profile['emails']:
        if not EMAIL_RE.fullmatch(entry['value']):
            raise errors.Oops('That does not look like an email address.')
    if email and email2 and str(email).strip().lower() == str(email2).strip().lower():
        raise errors.Oops('The other email has to be different from the first one.')
    if profile['place'] not in laws.PLACES:
        raise errors.Oops('Where you live must be one of: ' + ', '.join(laws.PLACES))
    for loc in profile['locations']:
        if normalize_country(loc.get('country')) in ('US', 'CA') and loc.get('region') and not (len(loc['region']) == 2 and loc['region'].isalpha()):
            raise errors.Oops(f'Use the 2-letter US state or Canadian province abbreviation (e.g. TX, CA, ON) instead of "{loc["region"]}".')
    has_search_email = bool(lookup_emails(profile))
    has_any_search_id = bool(included_names(profile)) or has_search_email or bool(included_phones(profile)) or bool(included_locations(profile)) or bool(included_street_addresses(profile))
    if emails is None and email2 == '' and profile.get('reply_only') and not has_search_email:
        raise errors.Oops('An address used only for privacy requests needs the address brokers know as the other email, so they can find you.')
    if not has_any_search_id:
        raise errors.Oops('Select at least one search identifier to include in letters (a name, search email, phone, or location).')
    if profile.get('reply_only') and not (has_search_email or bool(included_names(profile))):
        raise errors.Oops('A reply-only email needs at least one search identifier (name or search email) so brokers can match your records.')

    state['profile'] = profile
    return state['profile']


def own_emails(profile):
    norm = normalize_profile(profile) or {}
    return [e['value'] for e in norm.get('emails', [])]


def included_names(profile):
    norm = normalize_profile(profile) or {}
    return [n for n in norm.get('names', []) if n.get('include', True) and n.get('value')]


def included_locations(profile):
    norm = normalize_profile(profile) or {}
    return [loc for loc in norm.get('locations', []) if loc.get('include', True) and any(loc.get(k) for k in ('city', 'region', 'country'))]


def included_phones(profile):
    norm = normalize_profile(profile) or {}
    return [p['value'] for p in norm.get('phones', []) if p.get('include') and p.get('value')]


def included_street_addresses(profile):
    norm = normalize_profile(profile) or {}
    return [a['value'] for a in norm.get('street_addresses', []) if a.get('include') and a.get('value')]


def lookup_emails(profile):
    """The addresses a broker is given to find you by. A mailbox tagged `reply_only` is NEVER one of them:
    no broker can hold it, and listing it would hand them a new address tied to your name."""
    norm = normalize_profile(profile) or {}
    return [e['value'] for e in norm.get('emails', []) if e.get('role') != 'reply_only' and e.get('include', True)]


def reply_only_note(profile):
    norm = normalize_profile(profile) or {}
    return ('I am writing from ' + norm['email'] + ', a burner address I use only for privacy requests. It is not in your records; '
            'please do not add it to them or link it to me. Communicate ONLY by replying to this burner email address — do not call, text/SMS, or mail me.') if norm.get('reply_only') and norm.get('email') else ''


DROP_TIP = ('You live in California, so use the state\'s own free service as well: DROP, at https://privacy.ca.gov/drop/ . One request there reaches every data broker '
            'registered in California, and they have to check it again at least every 45 days. It asks for your name, date of birth and ZIP code. '
            'This tool still covers brokers registered elsewhere, and it reads and answers what brokers write back.')


MORE = [(('california',), DROP_TIP),  # more than brokers: each step is free, and each line was read on the official page it links to
        (('california',), 'Check California\'s official Data Broker Registry (Cal. Civ. Code section 1798.99.80) for registered brokers and compliance status: https://cppa.ca.gov/data_broker_registry/'),
        (('california', 'oregon'), 'Turn on Global Privacy Control in your browser; Brave, DuckDuckGo and Firefox have it built in. California and Oregon say covered businesses must honour it as your request not to sell or share your data. https://oag.ca.gov/privacy/ccpa/gpc'),
        (('oregon',), 'Search Oregon\'s official Data Broker Registry (Division of Financial Regulation, HB 2052) for registered brokers and their direct opt-out instructions: https://dfr.oregon.gov/business/licensing/data-broker-registry/Pages/index.aspx'),
        (('texas',), 'Search Texas\'s official Data Broker Registry (Texas Secretary of State, Tex. Bus. & Com. Code Chapter 509) where covered brokers must publish opt-out notices: https://texas-sos.appianportalsgov.com/data-broker-registry'),
        (tuple(sorted(laws.US_PLACES)), 'Freeze your credit: free at Equifax, Experian and TransUnion, each one separately. Nobody can open a new credit account in your name until you lift it. https://consumer.ftc.gov/articles/credit-freezes-and-fraud-alerts'),
        (tuple(sorted(laws.US_PLACES)), 'Stop sales calls: the National Do Not Call Registry is free and never expires. Register online, or by phone from the number you want listed. It does not stop scammers. https://consumer.ftc.gov/articles/national-do-not-call-registry-faqs'),
        (tuple(sorted(laws.US_PLACES)), 'Identity stolen? Report it to the FTC and get a free recovery plan with the letters already filled in. https://consumer.ftc.gov/articles/what-know-about-identity-theft'),
        (tuple(sorted(laws.US_PLACES)), 'Optional nationwide broker opt-out index (public registry directory published by Vermont, usable from any US state): https://bizfilings.vermont.gov/online/DataBrokerSearch'),
        (('quebec', 'canada_other'), 'Stop sales calls: the National Do Not Call List is free and your number stays on it permanently. Telemarketers get 31 days to comply; charities, political parties and pollsters are exempt. https://lnnte-dncl.gc.ca/en'),
        (('quebec', 'canada_other'), 'See what the credit bureaus hold on you: the report is free from both Equifax and TransUnion. https://www.canada.ca/en/financial-consumer-agency/services/credit-reports-score/order-credit-report.html'),
        (('uk',), 'Stop sales calls: register your landline or mobile with the Telephone Preference Service, free of charge. https://ico.org.uk/for-the-public/nuisance-calls/'),
        (('uk',), 'Stop addressed marketing mail: the Mailing Preference Service is free and takes up to three months to work fully. It does not cover mail to "The Occupier". https://www.mpsonline.org.uk/'),
        (('australia',), 'Stop telemarketing calls: register your personal phone, mobile or fax number on the Do Not Call Register. It is free, and telemarketers have 30 days to stop. Registered charities may still call, and it does not stop scams or SMS marketing. https://www.donotcall.gov.au/consumers/faqs-for-consumers/'),
        (('australia',), 'See what the credit reporting bodies hold on you: each must give you your credit report free once every 3 months. https://www.oaic.gov.au/privacy/your-privacy-rights/credit-reporting/access-your-credit-report'),
        (('australia',), 'Victim of fraud, or likely to be? Ask a credit reporting body to ban your credit report. The ban lasts 21 days and can be extended. https://www.oaic.gov.au/privacy/your-privacy-rights/credit-reporting/fraud-and-your-credit-report'),
        (('australia',), 'Identity stolen? IDCARE, the national identity and cyber support service, helps individuals free of charge. https://www.idcare.org/'),
        (('india',), 'Choose which sales calls and messages can reach you: register your preference with TRAI\'s Customer Preference Registration Facility by SMS or a call to 1909, or through an app TRAI has approved. You can pick categories, times of day and days of the week. https://trai.gov.in/preference-registration'),
        (('india',), 'See what the credit bureaus hold on you: under the Reserve Bank of India\'s directions, each of the four credit information companies (CRIF, Equifax, Experian and TransUnion CIBIL) must give you one free full credit report, with your credit score, once a year (January to December), and show the link for it on its home page: https://rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=12926'),
        (('turkey',), 'Planning to take a refusal to the Board? Under the Communiqué on applications to the data controller (Article 5), an email counts only if it comes from an address you gave the company before and it holds on file; otherwise send the request in writing, by registered email (KEP), or with a secure electronic or mobile signature. Article 5(2) also asks for your T.C. identity number (or, for a foreigner, nationality and passport number) and an address for notices, which this tool\'s letters leave out. https://www.resmigazete.gov.tr/eskiler/2018/03/20180310-6.htm'),
        (('eu',), 'Any organisation, not only a broker, has one month to answer a deletion request (two more for a complex one) and cannot charge for an ordinary one. No answer? Complain to your data protection authority: https://www.edpb.europa.eu/about-edpb/about-edpb/members_en')]


def more(state):
    return [text for places, text in MORE if need_profile(state)['place'] in places]


def need_profile(state):
    if not state.get('profile'):
        raise errors.Oops('Tell me who you are first: run "setup".')
    return state['profile']


def law_of(state):
    return laws.PLACES[need_profile(state)['place']][1]
