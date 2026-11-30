"""Consistent error envelope: {"error": {"code", "message", "fields"}}."""
from django.core.exceptions import PermissionDenied, ValidationError as DjangoValidationError
from django.http import Http404
from rest_framework import exceptions, status
from rest_framework.response import Response
from rest_framework.views import exception_handler as drf_handler


class ConflictError(exceptions.APIException):
    status_code = status.HTTP_409_CONFLICT
    default_code = "conflict"
    default_detail = "The resource was changed by another request."


class WorkspaceLocked(exceptions.APIException):
    status_code = status.HTTP_402_PAYMENT_REQUIRED
    default_code = "workspace_locked"
    default_detail = "Your workspace is read-only. Renew your subscription to create new records."


def exception_handler(exc, context):
    if isinstance(exc, DjangoValidationError):
        exc = exceptions.ValidationError(exc.message_dict if hasattr(exc, "message_dict") else exc.messages)
    elif isinstance(exc, Http404):
        exc = exceptions.NotFound()
    elif isinstance(exc, PermissionDenied):
        exc = exceptions.PermissionDenied()

    response = drf_handler(exc, context)
    if response is None:
        return None

    data = response.data
    code = getattr(exc, "default_code", "error")
    if isinstance(exc, exceptions.APIException):
        codes = exc.get_codes()
        if isinstance(codes, str):
            code = codes
    fields = None
    if isinstance(exc, exceptions.ValidationError):
        code = "validation_error"
        message = "Please correct the highlighted fields."
        fields = data if isinstance(data, dict) else {"non_field_errors": data}
        if isinstance(data, list) and data:
            message = str(data[0])
        elif isinstance(data, dict) and list(data.keys()) == ["non_field_errors"]:
            message = str(data["non_field_errors"][0])
    else:
        message = data.get("detail", str(exc)) if isinstance(data, dict) else str(data)
    return Response(
        {"error": {"code": code, "message": str(message), "fields": fields}},
        status=response.status_code,
        headers=response.headers if hasattr(response, "headers") else None,
    )
