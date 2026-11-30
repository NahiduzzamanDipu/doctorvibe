from django.shortcuts import get_object_or_404
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.billing.api import public_plans

from .models import PUBLIC_KEYS, ContentPage, all_settings


class PublicConfigView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        s = all_settings()
        return Response({"settings": {k: v for k, v in s.items() if k in PUBLIC_KEYS}, "plans": public_plans()})


class PublicContentView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request, slug):
        page = get_object_or_404(ContentPage, slug=slug, is_published=True)
        return Response({"slug": page.slug, "title": page.title, "body": page.body, "updated_at": page.updated_at})
