import hashlib
import secrets
import time

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import HTTPException
from pydantic import BaseModel, Field

from db import Login, Session, User

hasher = PasswordHasher()
roles = {
    "Administrator": ["admin", "edit", "review", "approve", "export"],
    "Operator": ["edit"],
    "Reviewer": ["review"],
    "Approver": ["approve", "export"],
    "Read only": [],
}


class Credentials(BaseModel):
    name: str = Field(min_length=1, max_length=64, pattern=r"^[\w.@-]+$")
    password: str = Field(min_length=12, max_length=256)
    role: str = "Read only"
    scope: list[int] = []


def check(ok, message="Access denied", code=422):
    if not ok:
        raise HTTPException(code, message)


def digest(s):
    return hashlib.sha256(s.encode()).hexdigest()


def db():
    with Session.begin() as s:
        yield s


def current(s, request, permission=None):
    login = s.get(Login, digest(request.cookies.get("sid", "")))
    check(login and login.expires > time.time(), "Sign in again", 401)
    u = s.get(User, login.user)
    check(not permission or permission in roles[u.role], "Permission required", 403)
    return u


def access(u, p):
    return not u.scope or p in u.scope


def create_user(s, c, first=False):
    check(c.role in roles, "Unknown role")
    u = User(
        name=c.name,
        password=hasher.hash(c.password),
        role="Administrator" if first else c.role,
        scope=[] if first else c.scope,
    )
    if first:
        u.id = 0
    s.add(u)
    s.flush()
    return u


def signin(s, c, response):
    u = s.query(User).filter_by(name=c.name).first()
    try:
        check(u and hasher.verify(u.password, c.password), "Invalid credentials", 401)
    except VerifyMismatchError:
        raise HTTPException(401, "Invalid credentials")
    token = secrets.token_urlsafe(32)
    s.add(Login(token=digest(token), user=u.id, expires=int(time.time()) + 28800))
    response.set_cookie("sid", token, httponly=True, samesite="strict", max_age=28800)
