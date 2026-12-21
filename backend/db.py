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
from sqlalchemy.orm import declarative_base, relationship, sessionmaker

from storage import location

engine = create_engine(location())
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


class Dataset(Base):
    __tablename__ = "datasets"
    id = pk()
    name = Column(String, nullable=False, unique=True)
    kind = required(String)
    fields = required(JSON)
    scope = Column(Integer, ForeignKey("packages.id"))
    details = required(JSON)
    version = required(Integer)
    __mapper_args__ = {"version_id_col": version}


class Entry(Base):
    __tablename__ = "entries"
    id = pk()
    dataset = ref("datasets")
    identity = required(String)
    data = required(JSON)
    origin = required(JSON)
    revision = required(Integer)
    __mapper_args__ = {"version_id_col": revision}
    __table_args__ = (UniqueConstraint("dataset", "identity"),)


class WeldContext(Base):
    __tablename__ = "weld_context"
    record = Column(Integer, ForeignKey("records.id"), primary_key=True)
    category = Column(String, default="", nullable=False)
    material_from = Column(Integer, ForeignKey("entries.id"))
    material_to = Column(Integer, ForeignKey("entries.id"))
    iso = Column(Integer, ForeignKey("entries.id"))
    details = required(JSON)
    version = required(Integer)
    __mapper_args__ = {"version_id_col": version}


class Design(Base):
    __tablename__ = "designs"
    id = pk()
    owner = ref("users")
    kind = required(String)
    name = required(String)
    shared = required(Boolean)
    body = required(JSON)
    version = required(Integer)
    __mapper_args__ = {"version_id_col": version}


Record.context = relationship(WeldContext, uselist=False, lazy="selectin")
