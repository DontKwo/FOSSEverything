"""Automatic Network Monitor labels describe evidence and never assert trust."""
from __future__ import annotations

import pytest

from app.features.network_monitor.resolver import classify_connection_trust

CASES: tuple[tuple[str, str, str | None, tuple[str, str]], ...] = (
    ("svchost.exe", "203.0.113.9", None, ("System Component", "System name")),
    ("chrome.exe", "203.0.113.9", None, ("Web Browser", "Known app name")),
    ("mystery.exe", "127.0.0.1", "localhost", ("Local Subnet", "Local")),
    ("mystery.exe", "10.0.0.5", None, ("Local Subnet", "Local")),
    ("mystery.exe", "203.0.113.9", None, ("External IP", "Unverified")),
    ("mystery.exe", "203.0.113.9", "host.example.invalid", ("Application", "Unclassified")),
)


@pytest.mark.parametrize(("process_name", "remote_ip", "remote_domain", "expected"), CASES)
def test_labels(process_name: str, remote_ip: str, remote_domain: str | None, expected: tuple[str, str]) -> None:
    """Verify automatic connection trust labels match expected evidence categories."""
    assert classify_connection_trust(process_name, remote_ip, remote_domain) == expected


@pytest.mark.parametrize(("process_name", "remote_ip", "remote_domain"), [(row[0], row[1], row[2]) for row in CASES])
def test_no_automatic_label_claims_trust(process_name: str, remote_ip: str, remote_domain: str | None) -> None:
    """Verify no automatic label claims an unverified trust or safety guarantee."""
    joined = " ".join(classify_connection_trust(process_name, remote_ip, remote_domain)).lower()
    assert not any(word in joined for word in ("trusted", "safe", "verified cdn"))
