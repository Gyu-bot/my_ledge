from fastapi import APIRouter, Depends
from app.api.v1.endpoints.toss import router as toss_router
from app.api.v1.endpoints.asset_sources import router as asset_sources_router

from app.api.v1.endpoints.analytics import router as analytics_router
from app.api.v1.endpoints.assets import router as assets_router
from app.api.v1.endpoints.auth import router as auth_router
from app.api.v1.endpoints.auto_classification import (
    router as auto_classification_router,
)
from app.api.v1.endpoints.canonical_views import router as canonical_views_router
from app.api.v1.endpoints.data_management import router as data_management_router
from app.api.v1.endpoints.health import router as health_router
from app.api.v1.endpoints.installments import router as installments_router
from app.api.v1.endpoints.loan_mapping import router as loan_mapping_router
from app.api.v1.endpoints.metrics import router as metrics_router
from app.api.v1.endpoints.nature_axes import router as nature_axes_router
from app.api.v1.endpoints.net_worth import router as net_worth_router
from app.api.v1.endpoints.one_off_events import router as one_off_events_router
from app.api.v1.endpoints.profile import router as profile_router
from app.api.v1.endpoints.read_surface import router as read_surface_router
from app.api.v1.endpoints.schema import router as schema_router
from app.api.v1.endpoints.settlement_matches import router as settlement_matches_router
from app.api.v1.endpoints.settings import router as settings_router
from app.api.v1.endpoints.spending_limits import router as spending_limits_router
from app.api.v1.endpoints.transactions import router as transactions_router
from app.api.v1.endpoints.transfer_purpose import router as transfer_purpose_router
from app.api.v1.endpoints.upload import router as upload_router
from app.api.v1.endpoints.upload_review import router as upload_review_router
from app.core.security import require_login

# T063: everything except health and login needs an API key or a login cookie.
# New routers go on ``protected_router``.
protected_router = APIRouter(dependencies=[Depends(require_login)])
protected_router.include_router(upload_router)
protected_router.include_router(upload_review_router)
protected_router.include_router(schema_router)
protected_router.include_router(canonical_views_router)
protected_router.include_router(settings_router)
protected_router.include_router(auto_classification_router)
protected_router.include_router(analytics_router)
protected_router.include_router(metrics_router)
protected_router.include_router(nature_axes_router)
protected_router.include_router(net_worth_router)
protected_router.include_router(transfer_purpose_router)
protected_router.include_router(assets_router)
protected_router.include_router(asset_sources_router)
protected_router.include_router(profile_router)
protected_router.include_router(installments_router)
protected_router.include_router(loan_mapping_router)
protected_router.include_router(data_management_router)
protected_router.include_router(settlement_matches_router)
protected_router.include_router(transactions_router)
protected_router.include_router(one_off_events_router)
protected_router.include_router(spending_limits_router)
protected_router.include_router(read_surface_router)

protected_router.include_router(toss_router)

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(health_router)
api_router.include_router(auth_router)
api_router.include_router(protected_router)
