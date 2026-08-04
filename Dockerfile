# Multi-stage build: Reduce image size by separating build and runtime
# Stage 1: Builder
FROM node:20 AS builder

WORKDIR /app

# Copy package files
COPY package*.json ./
COPY tsconfig*.json ./
COPY nest-cli.json ./

# Install dependencies
RUN npm ci

# Copy source code
COPY src ./src

# Build NestJS application
RUN npm run build

# Stage 2: Runtime
FROM node:20-slim

WORKDIR /app

# Install dumb-init (manejo de señales) y LibreOffice (soffice) para convertir
# plantillas DOCX/ODT -> PDF en documento-generico. fonts-liberation da las
# fuentes tipo Arial/Times que usan las plantillas Word.
RUN apt-get update && apt-get install -y --no-install-recommends \
    dumb-init libreoffice-writer fonts-liberation \
    && rm -rf /var/lib/apt/lists/*

# Copy package files
COPY package*.json ./

# Install only production dependencies
RUN npm ci --omit=dev

# Copy built application from builder stage
COPY --from=builder /app/dist ./dist

# Assets del motor pdfmake (generacion de documentos): el pdf-engine lee las fuentes Roboto de
# /app/fonts y el membrete de /app/src/assets. Sin esto, el backend no arranca (valida al iniciar).
COPY fonts ./fonts
COPY src/assets ./src/assets

# Create non-root user for security
RUN groupadd -g 1001 nodejs
RUN useradd -m -u 1001 -g nodejs nestjs

# El backend crea /app/uploads/soportes al arrancar. Como uploads es un volumen, Docker
# lo inicializa con el dueño de esta carpeta en la imagen: la dejamos como nestjs para que
# el usuario no-root pueda escribir (si no, EACCES y el contenedor reinicia en bucle).
RUN mkdir -p /app/uploads && chown -R nestjs:nodejs /app/uploads

USER nestjs

# Expose port
EXPOSE 3002

# Use dumb-init to handle signals
ENTRYPOINT ["dumb-init", "--"]

# Start application
CMD ["node", "dist/main"]
