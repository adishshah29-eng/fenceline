"""One kind of error for every "no" the API gives. Codes come from section 6 of shared/API.md."""


class Refusal(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
