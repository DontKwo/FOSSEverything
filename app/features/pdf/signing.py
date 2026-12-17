"""PKCS#12 PDF digital signing and verification using pikepdf and cryptography."""
from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import io
import os
from pathlib import Path
from typing import Any

from cryptography import x509
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, padding, rsa
from cryptography.hazmat.primitives.serialization import pkcs12, pkcs7
from cryptography.x509.oid import NameOID
import pikepdf

_CONTENTS_HEX_LEN = 16384
_BYTERANGE_PLACEHOLDER = b"/ByteRange [0 0000000000 0000000000 0000000000]"
_OID_MESSAGE_DIGEST = "1.2.840.113549.1.9.4"
_HASH_BY_OID: dict[str, Any] = {
    "2.16.840.1.101.3.4.2.1": hashes.SHA256,
    "2.16.840.1.101.3.4.2.2": hashes.SHA384,
    "2.16.840.1.101.3.4.2.3": hashes.SHA512,
    "1.3.14.3.2.26": hashes.SHA1,
}


def _cert_common_name(cert: x509.Certificate) -> str:
    attrs = cert.subject.get_attributes_for_oid(NameOID.COMMON_NAME)
    if attrs:
        return str(attrs[0].value)
    return cert.subject.rfc4514_string()


def _der_exact_len(blob: bytes) -> int:
    # Return exact byte length of the leading DER TLV structure.
    if len(blob) < 2:
        return len(blob)
    length_byte = blob[1]
    if length_byte < 0x80:
        return min(len(blob), 2 + length_byte)
    num_octets = length_byte & 0x7F
    if num_octets == 0 or 2 + num_octets > len(blob):
        return len(blob)
    body_len = int.from_bytes(blob[2 : 2 + num_octets], "big")
    return min(len(blob), 2 + num_octets + body_len)


def _format_pdf_date(now: datetime) -> str:
    utc = now.astimezone(timezone.utc)
    return utc.strftime("D:%Y%m%d%H%M%SZ")


def _read_der_tlv(blob: bytes, offset: int) -> tuple[int, bytes, bytes, int]:
    # Read one DER tag-length-value element at offset and return (tag, raw_tlv, value_bytes, next_offset).
    if offset >= len(blob):
        raise ValueError("Truncated DER structure")
    tag = blob[offset]
    len_pos = offset + 1
    if len_pos >= len(blob):
        raise ValueError("Truncated DER length")
    first_len = blob[len_pos]
    if first_len < 0x80:
        val_start = len_pos + 1
        val_len = first_len
    else:
        num_octets = first_len & 0x7F
        val_start = len_pos + 1 + num_octets
        if num_octets == 0 or val_start > len(blob):
            raise ValueError("Invalid DER length encoding")
        val_len = int.from_bytes(blob[len_pos + 1 : val_start], "big")
    next_offset = val_start + val_len
    if next_offset > len(blob):
        raise ValueError("DER element extends past buffer")
    return tag, blob[offset:next_offset], blob[val_start:next_offset], next_offset


def _iter_der_children(blob: bytes) -> list[tuple[int, bytes, bytes]]:
    # Decode all concatenated DER TLV children within a constructed value buffer.
    children: list[tuple[int, bytes, bytes]] = []
    pos = 0
    while pos < len(blob):
        tag, raw_tlv, item_bytes, pos = _read_der_tlv(blob, pos)
        children.append((tag, raw_tlv, item_bytes))
    return children


def _decode_der_oid(oid_bytes: bytes) -> str:
    # Decode DER OBJECT IDENTIFIER value bytes to dotted decimal notation.
    if not oid_bytes:
        return ""
    arcs = [oid_bytes[0] // 40, oid_bytes[0] % 40]
    acc = 0
    for byte in oid_bytes[1:]:
        acc = (acc << 7) | (byte & 0x7F)
        if not (byte & 0x80):
            arcs.append(acc)
            acc = 0
    return ".".join(str(arc) for arc in arcs)


def _extract_signer_fields(cms_der: bytes) -> tuple[str, bytes, bytes, bytes]:
    # Extract (digest_oid, message_digest, signed_attrs_der, signature_bytes) from DER SignedData.
    _, _, ci_val, _ = _read_der_tlv(cms_der, 0)
    ci_children = _iter_der_children(ci_val)
    _, _, sd_wrapped = ci_children[1]
    _, _, sd_val, _ = _read_der_tlv(sd_wrapped, 0)
    sd_children = _iter_der_children(sd_val)
    signer_infos_val = sd_children[-1][2]
    _, _, si_val = _iter_der_children(signer_infos_val)[0]
    si_children = _iter_der_children(si_val)

    alg_children = _iter_der_children(si_children[2][2])
    digest_oid = _decode_der_oid(alg_children[0][2])

    idx = 3
    msg_digest = b""
    attrs_der = b""
    if idx < len(si_children) and si_children[idx][0] == 0xA0:
        _, attrs_raw, attrs_val = si_children[idx]
        attrs_der = b"\x31" + attrs_raw[1:]
        for _tag, _raw, attr_val in _iter_der_children(attrs_val):
            attr_parts = _iter_der_children(attr_val)
            if len(attr_parts) >= 2 and _decode_der_oid(attr_parts[0][2]) == _OID_MESSAGE_DIGEST:
                set_items = _iter_der_children(attr_parts[1][2])
                if set_items:
                    msg_digest = set_items[0][2]
                break
        idx += 1

    # Skip signatureAlgorithm to read the OCTET STRING signature value.
    idx += 1
    signature_bytes = si_children[idx][2]
    return digest_oid, msg_digest, attrs_der, signature_bytes


def _verify_cert_signature(cert: x509.Certificate, hash_cls: Any, payload: bytes, signature: bytes) -> bool:
    pub = cert.public_key()
    try:
        if isinstance(pub, rsa.RSAPublicKey):
            pub.verify(signature, payload, padding.PKCS1v15(), hash_cls())
            return True
        if isinstance(pub, ec.EllipticCurvePublicKey):
            pub.verify(signature, payload, ec.ECDSA(hash_cls()))
            return True
    except InvalidSignature:
        return False
    return False


def sign_pdf_with_pkcs12(
    input_path: str,
    output_path: str,
    pfx_path: str,
    password: str = "",
    *,
    reason: str = "Document signed with FOSSEverything",
    location: str = "",
    signer_name: str = "",
) -> dict[str, Any]:
    """Sign a PDF non-destructively using a PKCS#12 (.pfx/.p12) certificate."""
    if os.path.abspath(input_path) == os.path.abspath(output_path):
        raise ValueError("Output path must differ from input PDF path for non-destructive signing.")

    pfx_bytes = Path(pfx_path).read_bytes()
    pw_bytes = password.encode("utf-8") if password else None
    private_key, cert, extra_certs = pkcs12.load_key_and_certificates(pfx_bytes, pw_bytes)
    if private_key is None or cert is None:
        raise ValueError("PKCS#12 bundle must contain both a private key and signing certificate.")

    display_name = signer_name.strip() or _cert_common_name(cert)
    contents_placeholder = b"\x00" * (_CONTENTS_HEX_LEN // 2)

    with pikepdf.open(input_path) as pdf:
        if len(pdf.pages) == 0:
            raise ValueError("Cannot sign a PDF with zero pages.")

        sig_dict = pdf.make_indirect(
            pikepdf.Dictionary({
                "/Type": pikepdf.Name("/Sig"),
                "/Filter": pikepdf.Name("/Adobe.PPKLite"),
                "/SubFilter": pikepdf.Name("/adbe.pkcs7.detached"),
                "/Name": display_name,
                "/Reason": reason,
                "/M": _format_pdf_date(datetime.now(timezone.utc)),
                "/ByteRange": pikepdf.Array([0, 1000000000, 1000000000, 1000000000]),
                "/Contents": pikepdf.String(contents_placeholder),
            })
        )
        if location.strip():
            sig_dict["/Location"] = location.strip()

        page0 = pdf.pages[0]
        annot = pdf.make_indirect(
            pikepdf.Dictionary({
                "/Type": pikepdf.Name("/Annot"),
                "/Subtype": pikepdf.Name("/Widget"),
                "/FT": pikepdf.Name("/Sig"),
                "/T": f"Signature_{len(list(pdf.Root.get('/AcroForm', {}).get('/Fields', [])) ) + 1}",
                "/F": 132,
                "/Rect": pikepdf.Array([0, 0, 0, 0]),
                "/P": page0.obj,
                "/V": sig_dict,
            })
        )
        annots = page0.get("/Annots", pikepdf.Array([]))
        annots.append(annot)
        page0["/Annots"] = annots

        if "/AcroForm" not in pdf.Root:
            pdf.Root["/AcroForm"] = pikepdf.Dictionary({
                "/Fields": pikepdf.Array([]),
                "/SigFlags": 3,
            })
        pdf.Root["/AcroForm"]["/SigFlags"] = 3
        pdf.Root["/AcroForm"]["/Fields"].append(annot)

        buf = io.BytesIO()
        pdf.save(buf, object_stream_mode=pikepdf.ObjectStreamMode.disable)
        raw = bytearray(buf.getvalue())

    zeros_hex = b"<" + (b"0" * 64)
    contents_pos = raw.rfind(zeros_hex)
    if contents_pos < 0:
        raise RuntimeError("Failed to locate signature /Contents placeholder in generated PDF.")
    lt_idx = contents_pos
    gt_idx = raw.find(b">", lt_idx)
    if gt_idx < 0:
        raise RuntimeError("Malformed /Contents hex placeholder in generated PDF.")

    br_start = raw.rfind(b"/ByteRange [", 0, lt_idx)
    if br_start < 0:
        raise RuntimeError("Failed to locate /ByteRange placeholder in generated PDF.")
    br_end = raw.find(b"]", br_start) + 1
    slot_len = br_end - br_start

    range_len_1 = lt_idx
    range_start_2 = gt_idx + 1
    range_len_2 = len(raw) - range_start_2
    br_formatted = f"/ByteRange [0 {range_len_1} {range_start_2} {range_len_2}]".encode("ascii")
    if len(br_formatted) > slot_len:
        br_padded = f"/ByteRange[0 {range_len_1} {range_start_2} {range_len_2}]".encode("ascii")
        if len(br_padded) > slot_len:
            raise RuntimeError("ByteRange exceeded placeholder capacity.")
        br_formatted = br_padded
    raw[br_start:br_end] = br_formatted + (b" " * (slot_len - len(br_formatted)))

    signed_payload = bytes(raw[:lt_idx] + raw[range_start_2:])
    builder = pkcs7.PKCS7SignatureBuilder().set_data(signed_payload).add_signer(cert, private_key, hashes.SHA256())
    for chain_cert in extra_certs or []:
        builder = builder.add_certificate(chain_cert)

    cms_der = builder.sign(serialization.Encoding.DER, [pkcs7.PKCS7Options.DetachedSignature, pkcs7.PKCS7Options.Binary])
    hex_sig = cms_der.hex().encode("ascii")
    max_hex = gt_idx - lt_idx - 1
    if len(hex_sig) > max_hex:
        raise RuntimeError("CMS signature exceeded allocated /Contents buffer.")
    raw[lt_idx + 1 : lt_idx + 1 + len(hex_sig)] = hex_sig

    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
    Path(output_path).write_bytes(bytes(raw))

    return {
        "output_path": output_path,
        "signer": display_name,
        "subject": cert.subject.rfc4514_string(),
        "sha256": hashlib.sha256(signed_payload).hexdigest(),
        "byte_range": [0, range_len_1, range_start_2, range_len_2],
    }


def verify_pdf_signatures(pdf_path: str) -> dict[str, Any]:
    """Verify embedded PKCS#7 /adbe.pkcs7.detached signatures and byte-range integrity."""
    raw = Path(pdf_path).read_bytes()
    signatures: list[dict[str, Any]] = []

    with pikepdf.open(pdf_path) as pdf:
        acro = pdf.Root.get("/AcroForm")
        fields = acro.get("/Fields", []) if acro else []
        for field in fields:
            sig = field.get("/V")
            if sig is None:
                continue
            byte_range = [int(x) for x in sig.get("/ByteRange", [])]
            raw_contents = bytes(sig.get("/Contents", b""))
            cms_der = raw_contents[: _der_exact_len(raw_contents)]

            entry: dict[str, Any] = {
                "field": str(field.get("/T", "Signature")),
                "name": str(sig.get("/Name", "")),
                "reason": str(sig.get("/Reason", "")),
                "signed_at": str(sig.get("/M", "")),
                "byte_range": byte_range,
                "valid": False,
                "integrity_ok": False,
                "signature_ok": False,
                "error": None,
            }

            if len(byte_range) != 4 or byte_range[0] != 0 or byte_range[2] <= byte_range[1]:
                entry["error"] = "Invalid signature ByteRange"
                signatures.append(entry)
                continue

            b0, b1, b2, b3 = byte_range
            if b2 + b3 > len(raw):
                entry["error"] = "Signature ByteRange extends past end of PDF"
                signatures.append(entry)
                continue

            gap_hex = raw[b1 + 1 : b2 - 1].rstrip(b"0").rstrip()
            if len(gap_hex) > len(cms_der) * 2 + 2:
                entry["error"] = "Unexpected unhashed gap data in ByteRange"
                signatures.append(entry)
                continue

            signed_payload = raw[b0 : b0 + b1] + raw[b2 : b2 + b3]
            try:
                certs = pkcs7.load_der_pkcs7_certificates(cms_der)
                digest_oid, msg_digest, attrs_der, sig_bytes = _extract_signer_fields(cms_der)
                hash_cls = _HASH_BY_OID.get(digest_oid)
                if not certs or hash_cls is None or not sig_bytes:
                    entry["error"] = f"Unsupported CMS signature parameters ({digest_oid})"
                    signatures.append(entry)
                    continue

                digest_obj = hashes.Hash(hash_cls())
                digest_obj.update(signed_payload)
                actual_digest = digest_obj.finalize()
                integrity_ok = bool(msg_digest) and actual_digest == msg_digest
                verify_target = attrs_der if attrs_der else signed_payload
                sig_ok = any(_verify_cert_signature(cert, hash_cls, verify_target, sig_bytes) for cert in certs)

                entry["integrity_ok"] = integrity_ok
                entry["signature_ok"] = sig_ok
                entry["valid"] = integrity_ok and sig_ok
                entry["subject"] = certs[0].subject.rfc4514_string()
                if not entry["name"]:
                    entry["name"] = _cert_common_name(certs[0])
                if not integrity_ok:
                    entry["error"] = "PDF bytes modified after signing"
                elif not sig_ok:
                    entry["error"] = "Cryptographic signature verification failed"
            except Exception as exc:
                entry["error"] = f"{type(exc).__name__}: {exc}"

            signatures.append(entry)

    all_valid = bool(signatures) and all(item["valid"] for item in signatures)
    return {"signed": bool(signatures), "all_valid": all_valid, "signatures": signatures}
