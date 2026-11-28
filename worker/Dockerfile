FROM python:3.11-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    git \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY legacylens_worker ./legacylens_worker
COPY tests ./tests

ENV PYTHONUNBUFFERED=1

EXPOSE 8001

CMD ["python", "-m", "legacylens_worker.main"]
