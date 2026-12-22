# Roadmap

1. Validate against live feeds; tune staleness thresholds and the INCOMING_AT placement from observed data.
2. Use accumulated run-time and accuracy observations for better departure estimates (run times are already recorded).
3. Real-time-aware trip planning.
4. Second agency (LIRR or Metro-North publish GPS positions, which exercises the "reported" class).
5. Horizontal scaling: move the store and history to Redis/PostgreSQL if more than one server instance is needed.
6. Station interior / platform-level schematics where open data supports them.
