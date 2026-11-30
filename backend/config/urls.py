from django.contrib import admin
from django.http import JsonResponse
from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView
from rest_framework.routers import DefaultRouter

from apps.accounts import api as accounts
from apps.admin_api import api as admin_api
from apps.billing import api as billing
from apps.chambers import api as chambers
from apps.doctors import api as doctors
from apps.doctors import insights
from apps.followups import api as followups
from apps.medicines import api as medicines
from apps.patients import api as patients
from apps.platform import api as platform
from apps.prescriptions import api as rx

router = DefaultRouter(trailing_slash=True)
router.register("patients", patients.PatientViewSet, basename="patients")
router.register("patient-documents", patients.PatientDocumentViewSet, basename="patient-documents")
router.register("chambers", chambers.ChamberViewSet, basename="chambers")
router.register("appointments", chambers.AppointmentViewSet, basename="appointments")
router.register("prescriptions", rx.PrescriptionViewSet, basename="prescriptions")
router.register("prescription-designs", rx.DesignViewSet, basename="designs")
router.register("rx-templates", rx.RxTemplateViewSet, basename="rx-templates")
router.register("follow-ups", followups.FollowUpViewSet, basename="follow-ups")
router.register("medicines/custom", medicines.CustomMedicineViewSet, basename="custom-medicines")

admin_router = DefaultRouter(trailing_slash=True)
admin_router.register("plans", admin_api.PlanViewSet, basename="admin-plans")
admin_router.register("payments", admin_api.AdminPaymentViewSet, basename="admin-payments")
admin_router.register("medicines", admin_api.AdminMedicineViewSet, basename="admin-medicines")
admin_router.register("medicine-groups", admin_api.GroupViewSet, basename="admin-groups")
admin_router.register("generics", admin_api.GenericViewSet, basename="admin-generics")
admin_router.register("manufacturers", admin_api.ManufacturerViewSet, basename="admin-manufacturers")
admin_router.register("dosage-forms", admin_api.DosageFormViewSet, basename="admin-forms")
admin_router.register("imports", admin_api.ImportViewSet, basename="admin-imports")
admin_router.register("content", admin_api.ContentPageViewSet, basename="admin-content")

v1 = [
    # auth
    path("auth/csrf/", accounts.CsrfView.as_view()),
    path("auth/otp/", accounts.OTPRequestView.as_view()),
    path("auth/register/", accounts.RegisterView.as_view()),
    path("auth/login/", accounts.LoginView.as_view()),
    path("auth/login/verify/", accounts.LoginVerifyView.as_view()),
    path("auth/logout/", accounts.LogoutView.as_view()),
    path("auth/me/", accounts.MeView.as_view()),
    path("auth/password/reset/", accounts.PasswordResetView.as_view()),
    path("auth/password/change/", accounts.PasswordChangeView.as_view()),
    # doctor self-service
    path("doctor/profile/", doctors.ProfileView.as_view()),
    path("doctor/signature/", doctors.SignatureView.as_view()),
    path("doctor/photo/", doctors.PhotoView.as_view()),
    path("doctor/verification/", doctors.VerificationView.as_view()),
    path("doctor/verification/submit/", doctors.VerificationSubmitView.as_view()),
    path("doctor/verification/documents/", doctors.VerificationDocumentsView.as_view()),
    path("doctor/verification/documents/<uuid:pk>/", doctors.VerificationDocumentDetailView.as_view()),
    path("doctor/dashboard/", insights.DashboardView.as_view()),
    path("doctor/reports/", insights.ReportsView.as_view()),
    path("doctor/export/", insights.DataExportView.as_view()),
    path("notifications/", insights.NotificationsView.as_view()),
    # billing
    path("plans/", billing.PublicPlansView.as_view()),
    path("billing/subscription/", billing.SubscriptionView.as_view()),
    path("billing/instructions/", billing.PaymentInstructionsView.as_view()),
    path("billing/payments/", billing.PaymentsView.as_view()),
    path("billing/payments/<uuid:pk>/receipt/", billing.PaymentReceiptView.as_view()),
    path("billing/payments/<uuid:pk>/proof/", billing.PaymentProofView.as_view()),
    path("billing/gateway/init/", billing.GatewayInitView.as_view()),
    path("billing/gateway/sslcommerz/ipn/", billing.SSLCommerzIPNView.as_view()),
    # medicines (doctor)
    path("medicines/search/", medicines.MedicineSearchView.as_view()),
    path("medicines/quick/", medicines.MedicineQuickListView.as_view()),
    path("medicines/groups/", medicines.MedicineGroupsView.as_view()),
    path("medicines/<uuid:pk>/favorite/", medicines.FavoriteToggleView.as_view()),
    # prescriptions
    path("prescriptions/drafts/<uuid:client_id>/", rx.DraftSyncView.as_view()),
    # public
    path("public/config/", platform.PublicConfigView.as_view()),
    path("public/content/<slug:slug>/", platform.PublicContentView.as_view()),
    path("public/verify/<str:code>/", rx.PublicVerifyView.as_view()),
    path("public/rx/<str:token>/", rx.PublicSharedRxView.as_view()),
    # admin
    path("admin/dashboard/", admin_api.DashboardView.as_view()),
    path("admin/doctors/", admin_api.DoctorListView.as_view()),
    path("admin/doctors/<uuid:pk>/", admin_api.DoctorDetailView.as_view()),
    path("admin/doctors/<uuid:pk>/verification/", admin_api.DoctorVerificationActionView.as_view()),
    path("admin/doctors/<uuid:pk>/account/", admin_api.DoctorAccountActionView.as_view()),
    path("admin/doctors/<uuid:pk>/subscription/", admin_api.DoctorSubscriptionActionView.as_view()),
    path("admin/doctors/<uuid:pk>/reveal-nid/", admin_api.RevealNIDView.as_view()),
    path("admin/verification-documents/<uuid:pk>/file/", admin_api.VerificationDocumentFileView.as_view()),
    path("admin/audit-logs/", admin_api.AuditLogView.as_view()),
    path("admin/audit-logs/verify/", admin_api.AuditVerifyView.as_view()),
    path("admin/settings/", admin_api.SettingsView.as_view()),
    path("admin/", include(admin_router.urls)),
    path("", include(router.urls)),
]

urlpatterns = [
    path("api/v1/", include(v1)),
    path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
    path("api/docs/", SpectacularSwaggerView.as_view(url_name="schema")),
    path("healthz/", lambda r: JsonResponse({"ok": True})),
    path("django-admin/", admin.site.urls),
]
