"""Give a user the ADMIN role, or take it back. There is deliberately no API for this.

Run: ~/miniconda3/envs/eventapp/bin/python scripts/set_role.py someone@nyu.edu ADMIN
     ~/miniconda3/envs/eventapp/bin/python scripts/set_role.py someone@nyu.edu USER
The user must have logged in once, so their users row exists.
"""
import os
import sys

from dotenv import load_dotenv
from sqlalchemy import create_engine, text

from apply_schema import BACKEND_DIR

ROLES = ("USER", "ADMIN")


def main() -> None:
    if len(sys.argv) != 3 or sys.argv[2] not in ROLES:
        sys.exit("usage: set_role.py <email> USER|ADMIN")
    email, role = sys.argv[1].strip().lower(), sys.argv[2]

    load_dotenv(os.path.join(BACKEND_DIR, ".env"))
    engine = create_engine(os.environ["DATABASE_URL"])
    with engine.begin() as conn:
        updated = conn.execute(text("UPDATE users SET role = :role WHERE email = :email"), {"role": role, "email": email})
        if updated.rowcount == 0:
            sys.exit(f"No user with email {email}. They must log in once first.")
    print(f"{email} is now {role}")


if __name__ == "__main__":
    main()
