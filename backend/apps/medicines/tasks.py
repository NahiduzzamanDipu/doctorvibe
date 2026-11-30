from celery import shared_task

from .importer import apply_job, stage_job
from .models import ImportJob


@shared_task
def stage_import(job_id):
    stage_job(ImportJob.objects.get(pk=job_id))


@shared_task
def apply_import(job_id):
    apply_job(ImportJob.objects.get(pk=job_id))
