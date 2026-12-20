import os
from datetime import datetime, timezone

from sqlalchemy import (
    JSON,
    Boolean,
    Column,
    ForeignKey,
    Integer,
    LargeBinary,
    String,
    UniqueConstraint,
    create_engine,
    event,
)
from sqlalchemy.orm import declarative_base, sessionmaker

engine = create_engine(os.getenv("DATABASE_URL", "sqlite:///weldauto.db"))
if engine.dialect.name == "sqlite":

    @event.listens_for(engine, "connect")
    def enable_fk(conn, _):
        conn.execute("PRAGMA foreign_keys=ON")


Session = sessionmaker(engine, expire_on_commit=False)
Base = declarative_base()


def pk():
    return Column(Integer, primary_key=True)


def required(t):
    return Column(t, nullable=False)


def ref(table):
    return Column(Integer, ForeignKey(table + ".id"), nullable=False)


def now():
    return datetime.now(timezone.utc).isoformat()


class User(Base):
    __tablename__ = "users"
    id = pk()
    name = Column(String, unique=True, nullable=False)
    password = required(String)
    role = required(String)
    scope = required(JSON)


class Login(Base):
    __tablename__ = "sessions"
    token = Column(String, primary_key=True)
    user = ref("users")
    expires = required(Integer)


class Project(Base):
    __tablename__ = "projects"
    id = pk()
    name = Column(String, unique=True, nullable=False)


class Package(Base):
    __tablename__ = "packages"
    id = pk()
    project = ref("projects")
    name = required(String)
    config = required(JSON)
    version = required(Integer)
    __mapper_args__ = {"version_id_col": version}
    __table_args__ = (UniqueConstraint("project", "name"),)


class Record(Base):
    __tablename__ = "records"
    id = pk()
    package = ref("packages")
    kind = required(String)
    identity = required(String)
    data = required(JSON)
    status = required(String)
    choice = Column(Integer)
    submitted = required(Boolean)
    revision = required(Integer)
    __mapper_args__ = {"version_id_col": revision}
    __table_args__ = (UniqueConstraint("package", "kind", "identity"),)


class Batch(Base):
    __tablename__ = "imports"
    id = pk()
    package = ref("packages")
    name = required(String)
    source = required(LargeBinary)
    settings = required(JSON)
    rows = required(JSON)
    closed = required(Boolean)
    version = required(Integer)
    __mapper_args__ = {"version_id_col": version}


class Export(Base):
    __tablename__ = "exports"
    id = pk()
    name = required(String)
    snapshot = required(JSON)
    content = required(LargeBinary)


class Event(Base):
    __tablename__ = "events"
    id = pk()
    actor = ref("users")
    time = Column(String, default=now)
    action = required(String)
    package = Column(Integer, ForeignKey("packages.id"))
    record = Column(Integer, ForeignKey("records.id"), index=True)
    changes = required(JSON)
