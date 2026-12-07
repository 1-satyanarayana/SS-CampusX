# 10,000 Concurrent Student Scaling Architecture

```
Internet
  ↓
Cloudflare CDN + WAF (TLS Termination, Static Asset Caching, Bot/DDoS Mitigation)
  ↓
Application Load Balancer / Nginx (least_conn, max_fails=3 fail_timeout=15s, graceful drain)
  ├── React Static Frontend (Lazy-loaded Portal Chunks)
  └── API Load Balancer
        ├── Node.js API Instance 1 (Stateless, /health + /ready)
        ├── Node.js API Instance 2 (Stateless, /health + /ready)
        └── Node.js API Instance 3+ (Horizontal Auto-Scale on CPU > 65%)
              ↓
        Redis Cluster + BullMQ Background Workers
          (Identity Cache, Distributed Rate Limits, Excel Import/Export, Auto-Submit Sweep)
              ↓
        Supabase PostgreSQL (Supavisor Transaction Pooler Port 6543, Read Replicas)
              ↓
        Supabase Storage (Private Signed-URL Buckets)
```

## Key Production Tuning
- **Supavisor Pooling**: Configure backend PostgreSQL pooler URL (`?pgbouncer=true`) so 10+ API/worker instances share pooled connections cleanly without exhausting Postgres `max_connections`.
- **Stateless API Nodes**: No in-memory session affinity needed; JWTs verified against Supabase, identity cached in Redis for 30s, authoritative answers written directly to PostgreSQL.
- **Zero Answer Loss**: Client queues unsaved answers in `localStorage`, flushes on reconnect, and backend accepts idempotent sequence-checked upserts.
