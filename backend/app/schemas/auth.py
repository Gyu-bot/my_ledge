from pydantic import BaseModel, ConfigDict, Field, SecretStr


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # No max_length: its 422 body would echo the value. login() refuses long ones.
    password: SecretStr = Field(min_length=1)


class SessionResponse(BaseModel):
    authenticated: bool
    password_configured: bool
