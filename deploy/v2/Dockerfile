# Optimind V2 — Optimization Studio API (independent, non-root, healthchecked)
FROM python:3.12-slim AS base

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1

WORKDIR /app

COPY requirements-v2.lock /app/requirements-v2.lock
RUN pip install --no-cache-dir -r requirements-v2.lock

COPY pyproject.toml README.md /app/
COPY src /app/src
RUN pip install --no-cache-dir --no-deps /app

# non-root runtime user
RUN useradd -m -u 10001 optimind
USER optimind

EXPOSE 8031

# closed CORS by default; production MUST pass OPTIMIND_V2_ALLOWED_ORIGINS
ENV OPTIMIND_V2_ALLOWED_ORIGINS=""

HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if b'ok' in urllib.request.urlopen('http://127.0.0.1:8031/api/v2/health', timeout=2).read() else 1)"

CMD ["python", "-m", "uvicorn", "optimind.v2.webapi:app", "--host", "0.0.0.0", "--port", "8031", "--workers", "1"]
