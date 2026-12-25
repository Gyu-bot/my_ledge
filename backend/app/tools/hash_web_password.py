"""Print the ``WEB_PASSWORD_HASH=...`` line for ``.env``.

    uv run python -m app.tools.hash_web_password

Asks for the password twice without echoing it. When stdin is not a terminal
the password is read from its first line, so it never has to be an argument.
"""

import getpass
import sys

from app.core.web_session import MAX_PASSWORD_LENGTH, hash_password

MIN_PASSWORD_LENGTH = 10


def read_password() -> str:
    if not sys.stdin.isatty():
        return sys.stdin.readline().rstrip("\r\n")
    password = getpass.getpass("새 비밀번호: ")
    if getpass.getpass("한 번 더: ") != password:
        raise SystemExit("두 번 입력한 비밀번호가 다릅니다.")
    return password


def main() -> None:
    password = read_password()
    if not MIN_PASSWORD_LENGTH <= len(password) <= MAX_PASSWORD_LENGTH:
        raise SystemExit(
            f"비밀번호는 {MIN_PASSWORD_LENGTH}자 이상 {MAX_PASSWORD_LENGTH}자 이하여야 합니다."
        )
    print(f"WEB_PASSWORD_HASH={hash_password(password)}")


if __name__ == "__main__":
    main()
