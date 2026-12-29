"""The letters: first requests, reminders, answers to excuses and the final notice."""

from . import clock, errors, laws, person


def _format_location(loc):
    return ', '.join(loc[key] for key in ('city', 'region', 'country') if loc.get(key))


# People-search, credit, background-check, and property brokers where street address / DOB significantly improves match rate.
_STREET_SENSITIVE_HINTS = (
    'whitepages', 'spokeo', 'beenverified', 'intelius', 'peopleconnect', 'truthfinder',
    'instant checkmate', 'nuwber', 'family tree now', 'checkpeople', 'infopay',
    'lexisnexis', 'experian', 'equifax', 'transunion', 'corelogic', 'acxiom',
    'melissa', 'verisk', 'voterrecords', 'privateeye', 'mississippi tornado alley',
    'free data services', 'insightbridge', 'peoplesmart', 'epsilon',
)
_DOB_SENSITIVE_HINTS = (
    'beenverified', 'intelius', 'peopleconnect', 'truthfinder', 'instant checkmate',
    'checkpeople', 'lexisnexis', 'experian', 'equifax', 'transunion', 'classmates',
    'drop', 'verisk', 'insightbridge',
)


def broker_needs_street(broker, request=None):
    """Return True when a broker or its inspected form specifically requires street address verification."""
    if isinstance(request, dict):
        needs = (request.get('form_check') or {}).get('needs') or []
        if 'street address' in needs:
            return True
    if not isinstance(broker, dict):
        return False
    if broker.get('requires_street'):
        return True
    hay = f"{broker.get('name', '')} {broker.get('website', '')} {broker.get('rights_url', '')}".lower()
    return any(tok in hay for tok in _STREET_SENSITIVE_HINTS)


def broker_needs_dob(broker, request=None):
    """Return True when a broker or its inspected form specifically requires date of birth verification."""
    if isinstance(request, dict):
        needs = (request.get('form_check') or {}).get('needs') or []
        if 'date of birth' in needs:
            return True
    if not isinstance(broker, dict):
        return False
    if broker.get('requires_dob'):
        return True
    hay = f"{broker.get('name', '')} {broker.get('website', '')} {broker.get('rights_url', '')}".lower()
    return any(tok in hay for tok in _DOB_SENSITIVE_HINTS)


def details(profile, broker=None, request=None, force_sensitive=False):
    """FOSSEverything: Phase 2 + Smart Minimization formats selected identifiers while shielding street/DOB from generic brokers."""
    norm = person.normalize_profile(profile) or profile
    lines = []
    for item in person.included_names(norm):
        kind = item.get('kind', 'legal')
        label = 'Full legal name' if kind == 'legal' else 'Former name' if kind == 'former' else 'Also known as / Alias'
        lines.append(f"  {label}: {item['value']}")
    emails = person.lookup_emails(norm)
    if emails:
        lines.append('  Email address: ' + emails[0])
        for address in emails[1:]:
            lines.append('  Other email address: ' + address)
    for phone in person.included_phones(norm):
        lines.append('  Phone number: ' + phone)
    for loc in person.included_locations(norm):
        formatted = _format_location(loc)
        if formatted:
            prefix = 'Past location (no street address)' if loc.get('kind') == 'past' else 'Location (no street address)'
            lines.append(f'  {prefix}: {formatted}')

    street_mode = str(norm.get('street_mode') or ('always' if norm.get('include_street_address') else 'never')).lower()
    include_street = (
        street_mode == 'always'
        or (street_mode == 'smart' and (force_sensitive or broker is None or broker_needs_street(broker, request)))
    )
    if include_street:
        for addr in person.included_street_addresses(norm):
            lines.append('  Street address: ' + addr)

    dob_mode = str(norm.get('dob_mode') or ('always' if norm.get('include_date_of_birth') else 'never')).lower()
    include_dob = (
        dob_mode == 'always'
        or (dob_mode == 'smart' and (force_sensitive or broker is None or broker_needs_dob(broker, request)))
    )
    if include_dob and norm.get('date_of_birth'):
        lines.append('  Date of birth: ' + norm['date_of_birth'])
    return lines


def where(profile):
    locs = person.included_locations(profile)
    if locs:
        return _format_location(locs[0])
    return ', '.join(profile[key] for key in ('city', 'region', 'country') if profile.get(key))


BROKER_ASK = 'I am not pointing to one listing. Please locate only records matching me and the details below; do not affect people who share my name. Delete matching personal information, opt me out of its sale or sharing, and keep only the minimum suppression record needed to prevent re-listing. If you hold no matching record, please confirm that.'
# A platform is not a broker: you probably hold an account there. By default the letter leaves the account alone.
APP_KEEP = 'I am limiting this request. I hold or may hold an account with you, and I am not asking you to close it or to delete what I keep in it. Please apply the request above to the personal information you hold about me outside that account, such as information obtained from other companies, from other websites and apps, or from other people, and to any sale, sharing or use of my personal information for targeted advertising. If you hold nothing of that kind, please confirm that.'
APP_ALL = 'This request covers everything: any account registered to the email address below, everything in it, and any other personal information you hold about me. I understand that this closes the account and cannot be undone. If you need me to confirm it from inside the account, tell me how.'


# FOSSEverything: Mention official data broker registries where state law creates registration/deletion duties.
REGISTRY_OBLIGATIONS = {
    'ccpa': 'If you are registered as a data broker with the California Privacy Protection Agency under Cal. Civ. Code section 1798.99.80 et seq. (Delete Act), you must also honour centralized deletion requests through DROP.',
    'ocpa': 'Where registered on Oregon\'s Data Broker Registry with the Division of Financial Regulation, this request also exercises the opt-out and deletion channels you filed there.',
    'tdpsa': 'Where registered as a data broker with the Texas Secretary of State under Tex. Bus. & Com. Code Chapter 509, please process this deletion and opt-out request accordingly.',
}


def first_letter(profile, broker, law, ref, everything=None, request=None):
    subject = laws.LAW_NAME[law] + ' from ' + profile['name'] + ' [' + ref + ']'
    registry_note = REGISTRY_OBLIGATIONS.get(law, '') if everything is None else ''
    norm = person.normalize_profile(profile) or profile
    phone_note = (
        'Communication restriction: Any phone number above is listed ONLY so you can locate and remove it from your records. Do NOT call, text, or send SMS messages to it.'
        if person.included_phones(norm)
        else ''
    )
    body = '\n\n'.join([
        'To the privacy contact at ' + broker['name'] + ',',
        'I am ' + profile['name'] + '. This is my own request about my own personal information.',
        laws.LAW_TEXT[law],
        *filter(None, [registry_note]),
        BROKER_ASK if everything is None else APP_ALL if everything else APP_KEEP,
        'Details, provided only so that you can locate my records:\n' + '\n'.join(details(profile, broker=broker, request=request)),
        *filter(None, [person.reply_only_note(profile), phone_note]),
        'Please communicate ONLY by replying to this email address (do NOT call, text/SMS, or send postal mail) with confirmation of the action taken and the date it was completed, or the specific reason any part of this request is declined. Please do not use these details for any purpose other than processing this request.',
        'Reference ' + ref + '.',
        profile['name'],
    ])
    return subject, body


def reminder_letter(profile, broker, law, request):
    return 'Re: ' + request['subject'], '\n\n'.join([
        'To the privacy contact at ' + broker['name'] + ',',
        'I sent you a privacy request on ' + clock.day(request['sent_at']) + ' (reference ' + request['ref'] + '). That was ' + str(max(1, (clock.now() - request['sent_at']) // clock.DAY)) + ' days ago' + (' and I have no answer.' if request['state'] == 'sent' else ', and you have not confirmed that it was carried out.'),
        'Please act on it now and confirm the action taken and the date, or state the specific reason any part is declined. If you hold no record matching the details in that request, a reply saying so settles it.',
        profile['name'],
    ])


ANSWERS = {
    'use_form': 'You have directed this request to your web form or portal. I made it in writing to this address, which you publish for privacy matters. Please act on it using the details in my original request and the information you hold. If you will not accept a request by email, reply stating the legal requirement you rely on.',
    'wants_id': 'You have asked for an identity document. I do not agree to send one. Please verify this request from the details already provided and the information you hold. At the least, act on it as a request to stop publishing, selling and sharing the personal information that matches those details; that part discloses nothing to the requester. If you will not act without a document, reply stating the specific legal requirement you rely on.',
    'wants_details': 'You have asked for more details. The details in my original request are the ones I am providing. Please act on them, or reply stating which single further detail is strictly necessary and why.',
    'refused': 'You have declined this request. Please act on it at least as a request to stop publishing, selling and sharing the personal information that matches the details I provided. If you will not, reply stating the specific legal requirement you rely on.',
}
CCPA_OPT_OUT = 'California\'s regulations (11 CCR section 7026) do not allow a business to require a verifiable consumer request for an opt-out of sale or sharing.'


def answer_letter(profile, broker, law, request, kind):
    parts = ['To the privacy contact at ' + broker['name'] + ',', '', 'This concerns my privacy request ' + request['ref'] + ' of ' + clock.day(request['sent_at']) + '.', '', ANSWERS[kind]]
    if kind == 'wants_details':
        norm = person.normalize_profile(profile) or {}
        extra_lines = []
        if norm.get('street_mode') == 'smart' and not broker_needs_street(broker, request):
            for addr in person.included_street_addresses(norm):
                extra_lines.append('  Street address: ' + addr)
        if norm.get('dob_mode') == 'smart' and not broker_needs_dob(broker, request) and norm.get('date_of_birth'):
            extra_lines.append('  Date of birth: ' + norm['date_of_birth'])
        if extra_lines:
            parts[-1] = 'You asked for additional details to locate my record. Provided strictly so you can complete this deletion request:'
            parts += ['', '\n'.join(extra_lines), '', 'Please delete any matching records or reply stating which single further detail is strictly necessary and why.']
    if law == 'ccpa' and kind in ('wants_id', 'refused'):
        parts += ['', CCPA_OPT_OUT]
    return 'Re: ' + request['subject'], '\n'.join(parts + ['', profile['name']])


def final_notice(profile, broker, law, request):
    regulator = laws.REGULATOR[law][0]
    if not regulator:
        raise errors.Oops(laws.REGULATOR[law][1])
    deadline = clock.day(clock.now() + laws.NOTICE_DAYS * clock.DAY)
    return 'Re: ' + request['subject'], '\n\n'.join([
        'To the privacy contact at ' + broker['name'] + ',',
        'This concerns my privacy request ' + request['ref'] + ' of ' + clock.day(request['sent_at']) + '. You have declined it again.',
        'I would like to settle this with you directly. Please act on the request, or reply with a way to verify it that I can complete by email, by ' + deadline + '.',
        'If the request is still refused after that date, I will file a complaint about this refusal with ' + regulator + ' and will include this request and your replies.',
        'If you hold no record matching the details I provided, a reply saying so settles this request.',
        profile['name'],
    ])


def form_text(profile, law, ref):
    return laws.LAW_TEXT[law] + ' Please locate only records matching me; do not affect people who share my name. Reference ' + ref + '. ' + profile['name']


ID_WALL = 'Your web form will not accept this request without a government identity document, which I do not agree to provide. This letter is my request, made in writing to the address you publish for privacy matters.'


def with_id_wall(body, ref):
    """A first letter that goes by email because the broker's form demanded ID says why, just before its reference."""
    return body.replace('\n\nReference ' + ref + '.', '\n\n' + ID_WALL + '\n\nReference ' + ref + '.')
