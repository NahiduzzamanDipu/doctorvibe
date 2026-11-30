from django.test import RequestFactory

from apps.audit.service import client_ip


def test_client_ip_uses_render_cloudflare_header_and_ignores_spoofed_forwarded_chain():
    request = RequestFactory().get(
        "/",
        HTTP_CF_CONNECTING_IP="203.0.113.42",
        HTTP_X_FORWARDED_FOR="198.51.100.99, 203.0.113.42",
        REMOTE_ADDR="10.0.0.4",
    )

    assert client_ip(request) == "203.0.113.42"


def test_client_ip_falls_back_to_valid_remote_addr_without_proxy_header():
    request = RequestFactory().get("/", REMOTE_ADDR="2001:db8::1")

    assert client_ip(request) == "2001:db8::1"


def test_client_ip_rejects_invalid_addresses():
    request = RequestFactory().get("/", HTTP_CF_CONNECTING_IP="not-an-ip", REMOTE_ADDR="")

    assert client_ip(request) is None
