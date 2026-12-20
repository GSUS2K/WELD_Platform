FROM node:24-bookworm-slim AS web
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM python:3.14-slim
WORKDIR /app/backend
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt && useradd -m weld
COPY backend/ ./
COPY --from=web /app/frontend/dist /app/frontend/dist
USER weld
CMD ["sh","-c","python -m alembic upgrade head && exec python -m uvicorn main:app --host 0.0.0.0 --port 8000"]
