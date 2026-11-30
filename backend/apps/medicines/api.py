from django.utils import timezone
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.common.permissions import DoctorWorkspace, IsDoctor, get_doctor

from .models import DoctorMedicinePreference, DosageForm, Generic, Manufacturer, Medicine, MedicineGroup
from .search import search_medicines


def medicine_payload(m, extra=None):
    data = {
        "id": str(m.id),
        "brand_name": m.brand_name,
        "display_name": m.display_name,
        "generic": m.generic.name if m.generic else m.generic_text,
        "generic_text": m.generic_text,
        "manufacturer": m.manufacturer.name if m.manufacturer else "",
        "strength": m.strength,
        "dosage_form": m.dosage_form.name if m.dosage_form else "",
        "form_abbr": m.dosage_form.abbreviation if m.dosage_form else "",
        "route": m.route,
        "therapeutic_class": m.therapeutic_class,
        "groups": [g.name for g in m.groups.all()],
        "pack_info": m.pack_info,
        "status": m.status,
        "data_quality": m.data_quality,
        "is_custom": m.owner_id is not None,
        "is_favorite": getattr(m, "is_favorite", False),
    }
    if extra:
        data.update(extra)
    return data


class MedicineSearchView(APIView):
    permission_classes = [IsDoctor]

    def get(self, request):
        q = request.query_params.get("q", "")
        limit = min(int(request.query_params.get("limit", 20) or 20), 50)
        doctor = get_doctor(request)
        results = search_medicines(q, doctor=doctor, limit=limit)
        prefs = {
            p.medicine_id: p for p in DoctorMedicinePreference.objects.filter(doctor=doctor, medicine_id__in=[m.id for m in results])
        }
        out = []
        for m in results:
            p = prefs.get(m.id)
            out.append(medicine_payload(m, {"defaults": _defaults(p)}))
        return Response({"query": q, "results": out})


def _defaults(p):
    if not p:
        return None
    d = {"dose": p.default_dose, "frequency": p.default_frequency, "duration": p.default_duration, "instructions": p.default_instructions}
    return d if any(d.values()) else None


class MedicineQuickListView(APIView):
    """Favourites and recently used, for one-tap insertion."""

    permission_classes = [IsDoctor]

    def get(self, request):
        doctor = get_doctor(request)
        prefs = DoctorMedicinePreference.objects.filter(doctor=doctor, medicine__status=Medicine.Status.ACTIVE).select_related(
            "medicine__generic", "medicine__manufacturer", "medicine__dosage_form"
        ).prefetch_related("medicine__groups")
        favs = [medicine_payload(p.medicine, {"is_favorite": True, "defaults": _defaults(p)}) for p in prefs.filter(is_favorite=True)[:30]]
        recent = [
            medicine_payload(p.medicine, {"is_favorite": p.is_favorite, "defaults": _defaults(p)})
            for p in prefs.filter(last_used_at__isnull=False).order_by("-last_used_at")[:20]
        ]
        return Response({"favorites": favs, "recent": recent})


class FavoriteToggleView(APIView):
    permission_classes = [IsDoctor]

    def post(self, request, pk):
        doctor = get_doctor(request)
        m = Medicine.objects.filter(pk=pk).filter(owner__isnull=True).first() or Medicine.objects.filter(pk=pk, owner=doctor).first()
        if m is None:
            return Response(status=status.HTTP_404_NOT_FOUND)
        pref, _ = DoctorMedicinePreference.objects.get_or_create(doctor=doctor, medicine=m)
        pref.is_favorite = bool(request.data.get("favorite", not pref.is_favorite))
        pref.save(update_fields=["is_favorite"])
        return Response({"is_favorite": pref.is_favorite})


class CustomMedicineSerializer(serializers.Serializer):
    brand_name = serializers.CharField(max_length=200)
    generic = serializers.CharField(max_length=300, required=False, allow_blank=True)
    strength = serializers.CharField(max_length=80, required=False, allow_blank=True)
    dosage_form = serializers.CharField(max_length=100, required=False, allow_blank=True)
    manufacturer = serializers.CharField(max_length=200, required=False, allow_blank=True)


class CustomMedicineViewSet(viewsets.ViewSet):
    """Doctor-private medicines (not in the shared catalogue, never shown to other doctors)."""

    permission_classes = [DoctorWorkspace]

    def list(self, request):
        qs = Medicine.objects.filter(owner=get_doctor(request)).select_related("generic", "manufacturer", "dosage_form")
        return Response([medicine_payload(m) for m in qs])

    def create(self, request):
        s = CustomMedicineSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        form = DosageForm.objects.filter(normalized=d.get("dosage_form", "").strip().lower()).first() if d.get("dosage_form") else None
        mfr = Manufacturer.objects.filter(normalized=d.get("manufacturer", "").strip().lower()).first() if d.get("manufacturer") else None
        gen = Generic.objects.filter(normalized=d.get("generic", "").strip().lower()).first() if d.get("generic") else None
        m = Medicine(
            brand_name=d["brand_name"].strip(), generic=gen, generic_text=d.get("generic", ""), strength=d.get("strength", ""),
            dosage_form=form, manufacturer=mfr, owner=get_doctor(request), data_quality=Medicine.DataQuality.UNVERIFIED,
            import_source="doctor-custom", keywords=d.get("dosage_form", ""),
        )
        m.save()
        return Response(medicine_payload(m), status=status.HTTP_201_CREATED)

    def destroy(self, request, pk=None):
        m = Medicine.objects.filter(pk=pk, owner=get_doctor(request)).first()
        if m is None:
            return Response(status=status.HTTP_404_NOT_FOUND)
        m.status = Medicine.Status.ARCHIVED
        m.save()
        return Response(status=status.HTTP_204_NO_CONTENT)


class MedicineGroupsView(APIView):
    permission_classes = [IsDoctor]

    def get(self, request):
        return Response([{"id": str(g.id), "name": g.name} for g in MedicineGroup.objects.all()])


def record_usage(doctor, items):
    """Called on finalize: remembers usage and the doctor's own last-used instructions."""
    now = timezone.now()
    for it in items:
        if not it.medicine_id:
            continue
        pref, _ = DoctorMedicinePreference.objects.get_or_create(doctor=doctor, medicine_id=it.medicine_id)
        pref.use_count += 1
        pref.last_used_at = now
        pref.default_dose = it.dose[:60]
        pref.default_frequency = it.frequency[:60]
        pref.default_duration = it.duration[:60]
        pref.default_instructions = it.instructions[:200]
        pref.save()
