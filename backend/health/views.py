from __future__ import annotations

import logging

from django.db import connection
from django.http import HttpRequest, JsonResponse
from django.views.decorators.http import require_GET

logger = logging.getLogger(__name__)


@require_GET
def health(request: HttpRequest) -> JsonResponse:
    database_status = "unavailable"
    http_status = 503

    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
            cursor.fetchone()
        database_status = "connected"
        http_status = 200
    except Exception:
        logger.exception("PostgreSQL health check failed")

    payload = {
        "status": "ok" if http_status == 200 else "error",
        "service": "django",
        "database": database_status,
    }
    return JsonResponse(payload, status=http_status)
