"""Enforce append-only export files and audit events on both database engines."""

from alembic import op

revision = "02_append_only"
down_revision = "6a9fb3204e63"
tables = ("events", "exports")


def upgrade():
    if op.get_bind().dialect.name == "postgresql":
        op.execute("""CREATE FUNCTION prevent_rewrite() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN RAISE EXCEPTION 'Append-only table'; END; $$""")
        for table in tables:
            op.execute(
                f"CREATE TRIGGER frozen_{table} BEFORE UPDATE OR DELETE ON {table} FOR EACH ROW EXECUTE FUNCTION prevent_rewrite()"
            )
    else:
        for table in tables:
            for action in ("UPDATE", "DELETE"):
                op.execute(
                    f"CREATE TRIGGER frozen_{table}_{action} BEFORE {action} ON {table} BEGIN SELECT RAISE(ABORT,'Append-only table'); END"
                )


def downgrade():
    if op.get_bind().dialect.name == "postgresql":
        for table in tables:
            op.execute(f"DROP TRIGGER frozen_{table} ON {table}")
        op.execute("DROP FUNCTION prevent_rewrite()")
    else:
        for table in tables:
            for action in ("UPDATE", "DELETE"):
                op.execute(f"DROP TRIGGER frozen_{table}_{action}")
