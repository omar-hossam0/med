"""Database engine, session factory and FastAPI dependency.

Kept out of ``models.py`` so that importing the ORM never creates an engine or a
file, and out of ``router.py`` so the team can repoint ``DATABASE_URL`` at their
own Postgres instance without touching route code.

Nothing here is demo-specific: the engine is built lazily from
:class:`app.config.Settings` on first use.
"""

from __future__ import annotations

from collections.abc import Iterator
from typing import Any

from sqlalchemy import Engine, create_engine, event
from sqlalchemy.orm import Session, sessionmaker

from .config import Settings, get_settings
from .models import Base

_engine: Engine | None = None
_session_factory: sessionmaker[Session] | None = None


def _connect_args(database_url: str) -> dict[str, Any]:
    """SQLite needs ``check_same_thread=False`` because FastAPI uses a threadpool."""
    if database_url.startswith("sqlite"):
        return {"check_same_thread": False}
    return {}


def _enable_sqlite_foreign_keys(engine: Engine) -> None:
    """SQLite ignores FK constraints unless asked; cascades depend on them."""

    @event.listens_for(engine, "connect")
    def _set_pragma(dbapi_connection: Any, _connection_record: Any) -> None:
        cursor = dbapi_connection.cursor()
        try:
            cursor.execute("PRAGMA foreign_keys=ON")
        finally:
            cursor.close()


def get_engine(settings: Settings | None = None) -> Engine:
    """Return the process-wide engine, creating it on first call."""
    global _engine
    if _engine is None:
        config = settings or get_settings()
        _engine = create_engine(
            config.database_url,
            echo=config.db_echo,
            connect_args=_connect_args(config.database_url),
            pool_pre_ping=True,
            future=True,
        )
        if config.database_url.startswith("sqlite"):
            _enable_sqlite_foreign_keys(_engine)
    return _engine


def get_session_factory(settings: Settings | None = None) -> sessionmaker[Session]:
    """Return the session factory bound to :func:`get_engine`."""
    global _session_factory
    if _session_factory is None:
        _session_factory = sessionmaker(
            bind=get_engine(settings),
            autoflush=False,
            # Keeps ORM objects usable after commit, which matters because the
            # router serialises response models after committing.
            expire_on_commit=False,
            class_=Session,
        )
    return _session_factory


def init_db(settings: Settings | None = None) -> None:
    """Create any missing tables. Safe to call on every start-up."""
    Base.metadata.create_all(bind=get_engine(settings))


def get_db() -> Iterator[Session]:
    """FastAPI dependency yielding a request-scoped session."""
    db = get_session_factory()()
    try:
        yield db
    finally:
        db.close()


def reset_db_state() -> None:
    """Drop the cached engine/factory - used by tests that swap ``DATABASE_URL``."""
    global _engine, _session_factory
    if _engine is not None:
        _engine.dispose()
    _engine = None
    _session_factory = None


__all__ = [
    "get_db",
    "get_engine",
    "get_session_factory",
    "init_db",
    "reset_db_state",
]
