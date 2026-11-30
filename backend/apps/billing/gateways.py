"""Payment gateway abstraction.

SSLCommerz is the recommended first gateway (see docs/MARKET_RESEARCH.md). This adapter is
implemented against SSLCommerz's documented session + validation APIs but has NOT been exercised
against the sandbox in this repository: it activates only when credentials are configured, and
every IPN is re-validated server-to-server before any subscription is granted.
"""
import json
import urllib.parse
import urllib.request
from decimal import Decimal

from django.conf import settings


class GatewayNotConfigured(Exception):
    pass


class GatewayError(Exception):
    pass


class PaymentGateway:
    name = ""

    def is_configured(self) -> bool:
        raise NotImplementedError

    def create_session(self, payment, success_url, fail_url, cancel_url, ipn_url) -> str:
        raise NotImplementedError

    def validate(self, payload) -> dict:
        raise NotImplementedError


class SSLCommerzGateway(PaymentGateway):
    name = "sslcommerz"

    @property
    def base(self):
        return "https://sandbox.sslcommerz.com" if settings.SSLCOMMERZ_SANDBOX else "https://securepay.sslcommerz.com"

    def is_configured(self):
        return bool(settings.SSLCOMMERZ_STORE_ID and settings.SSLCOMMERZ_STORE_PASSWORD)

    def _post(self, url, data):
        req = urllib.request.Request(url, data=urllib.parse.urlencode(data).encode(), method="POST")
        with urllib.request.urlopen(req, timeout=20) as r:  # noqa: S310 - fixed https host
            return json.loads(r.read().decode())

    def _get(self, url, params):
        with urllib.request.urlopen(f"{url}?{urllib.parse.urlencode(params)}", timeout=20) as r:  # noqa: S310
            return json.loads(r.read().decode())

    def create_session(self, payment, success_url, fail_url, cancel_url, ipn_url):
        if not self.is_configured():
            raise GatewayNotConfigured("SSLCommerz credentials are not configured.")
        user = payment.doctor.user
        data = {
            "store_id": settings.SSLCOMMERZ_STORE_ID,
            "store_passwd": settings.SSLCOMMERZ_STORE_PASSWORD,
            "total_amount": str(payment.amount),
            "currency": "BDT",
            "tran_id": str(payment.id),
            "success_url": success_url,
            "fail_url": fail_url,
            "cancel_url": cancel_url,
            "ipn_url": ipn_url,
            "cus_name": user.full_name,
            "cus_phone": user.phone,
            "cus_email": user.email or "no-email@doctorvibe.invalid",
            "cus_add1": "N/A",
            "cus_city": "N/A",
            "cus_country": "Bangladesh",
            "shipping_method": "NO",
            "product_name": payment.plan.name,
            "product_category": "Subscription",
            "product_profile": "non-physical-goods",
        }
        resp = self._post(f"{self.base}/gwprocess/v4/api.php", data)
        if resp.get("status") != "SUCCESS" or not resp.get("GatewayPageURL"):
            raise GatewayError(resp.get("failedreason") or "Could not start payment session.")
        return resp["GatewayPageURL"]

    def validate(self, payload):
        """Server-to-server validation of an IPN. Never trust the IPN body alone."""
        val_id = payload.get("val_id")
        if not val_id:
            raise GatewayError("Missing val_id")
        resp = self._get(
            f"{self.base}/validator/api/validationserverAPI.php",
            {
                "val_id": val_id,
                "store_id": settings.SSLCOMMERZ_STORE_ID,
                "store_passwd": settings.SSLCOMMERZ_STORE_PASSWORD,
                "format": "json",
            },
        )
        if resp.get("status") not in ("VALID", "VALIDATED"):
            raise GatewayError(f"Validation status {resp.get('status')}")
        return {
            "tran_id": resp.get("tran_id"),
            "amount": Decimal(str(resp.get("amount", "0"))),
            "currency": resp.get("currency"),
            "bank_tran_id": resp.get("bank_tran_id", ""),
            "raw": resp,
        }


def get_gateway() -> PaymentGateway:
    return SSLCommerzGateway()
