# 0002: Local disk file storage behind a domain storage port

We define a storage port in the domain/application layer and default v1 to local disk storage (mounted as a persistent volume in deployment) with high-entropy file keys and generated thumbnails, rather than requiring S3/OSS/MinIO upfront. This keeps self-hosted single-node deployment dependency-free (matching `violet`) and lets the Go backend stream photos directly from disk into ZIP exports at high speed with zero egress cost, while preserving a clean adapter boundary to switch to S3-compatible object storage later.
