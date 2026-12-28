-- Synthetic seed data for StreamSphere (PostgreSQL 15+)
-- NOTE: All user accounts and payment IDs below are strictly synthetic test fixtures.
-- Passwords are set by the Node.js seed runner (`npm run db:seed`) using scrypt hashing.

INSERT INTO subscription_plans (code, name, description, monthly_price_cents, max_concurrent_streams, max_resolution, tier_rank)
VALUES
  ('free', 'Free Explorer', 'Ad-supported catalog, SD playback, 1 stream at a time.', 0, 1, '480p', 0),
  ('basic', 'Basic HD', 'Full HD library access, 2 concurrent streams, watchlists & history.', 999, 2, '1080p', 1),
  ('premium', 'Premium 4K', 'Everything in Basic plus 4K Ultra HD, early originals, 4 concurrent streams.', 1799, 4, '4k', 2)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  monthly_price_cents = EXCLUDED.monthly_price_cents,
  max_concurrent_streams = EXCLUDED.max_concurrent_streams,
  max_resolution = EXCLUDED.max_resolution,
  tier_rank = EXCLUDED.tier_rank;

INSERT INTO categories (slug, name, description, sort_order)
VALUES
  ('sci-fi', 'Sci-Fi', 'Speculative worlds, deep space expeditions, and near-future tech.', 1),
  ('documentary', 'Documentary', 'True stories, science deep dives, and cultural explorations.', 2),
  ('thriller', 'Thriller', 'High-stakes mysteries, espionage, and suspense.', 3),
  ('animation', 'Animation', 'Hand-crafted and CG animated shorts and features.', 4),
  ('drama', 'Drama', 'Character-driven cinema and prestige series.', 5),
  ('tech-talks', 'Tech Talks', 'Engineering architecture, distributed systems, and media pipelines.', 6)
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  sort_order = EXCLUDED.sort_order;

INSERT INTO content_titles (
  slug, title, synopsis, content_type, release_year, duration_seconds,
  maturity_rating, language, required_plan_code, status, featured,
  cast_members, tags, poster_url, backdrop_url, published_at
)
VALUES
  (
    'orbital-horizon',
    'Orbital Horizon',
    'When a relay satellite above Europa stops transmitting, a flight engineer and an archivist board a decaying tether station to recover the final telemetry before solar conjuncture.',
    'movie', 2026, 6720, 'PG-13', 'en', 'premium', 'published', TRUE,
    ARRAY['Elena Vance', 'Marcus Thorne', 'Sora Takahashi'],
    ARRAY['space', 'survival', 'hard-sci-fi', '4k'],
    'https://images.unsplash.com/photo-1451187580459-43490279c0fa?w=600&q=80',
    'https://images.unsplash.com/photo-1446776811953-b23d57bd21aa?w=1600&q=80',
    NOW() - INTERVAL '14 days'
  ),
  (
    'glass-meridian',
    'Glass Meridian',
    'A maritime insurer investigating vanished cargo containers discovers an underwater fiber-optic splice redirecting financial settlements across three continents.',
    'series', 2025, 3120, 'TV-MA', 'en', 'basic', 'published', TRUE,
    ARRAY['Nadia Okafor', 'Henrik Lindqvist', 'Dev Patel'],
    ARRAY['espionage', 'finance', 'ocean', 'mystery'],
    'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?w=600&q=80',
    'https://images.unsplash.com/photo-1505118380757-91f5f5632de0?w=1600&q=80',
    NOW() - INTERVAL '21 days'
  ),
  (
    'arctic-signal',
    'Arctic Signal',
    'Inside the world''s northernmost ground station, climate physicists and radio astronomers chase fleeting atmospheric echoes during polar night.',
    'documentary', 2025, 5100, 'G', 'en', 'free', 'published', FALSE,
    ARRAY['Dr. Ingrid Solberg', 'Tomasz Kowalski'],
    ARRAY['science', 'nature', 'arctic', 'astronomy'],
    'https://images.unsplash.com/photo-1531366936337-7c912a4589a7?w=600&q=80',
    'https://images.unsplash.com/photo-1483347756197-71ef80e95f73?w=1600&q=80',
    NOW() - INTERVAL '30 days'
  ),
  (
    'clockwork-lantern',
    'Clockwork Lantern',
    'In a rain-drenched floating harbor, a young watchmaker builds a miniature lighthouse to guide migrating paper cranes back before monsoon season.',
    'animation', 2026, 2640, 'G', 'en', 'free', 'published', FALSE,
    ARRAY['Maya Lin', 'Oliver Grant'],
    ARRAY['family', 'fantasy', 'hand-drawn', 'short'],
    'https://images.unsplash.com/photo-1519681393784-d120267933ba?w=600&q=80',
    'https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05?w=1600&q=80',
    NOW() - INTERVAL '10 days'
  ),
  (
    'zero-trust-streaming',
    'Zero-Trust Video Delivery',
    'An engineering deep dive covering signed CDN playback URLs, HMAC nonce replay defense, and PostgreSQL row-level locking for concurrent stream enforcement.',
    'short', 2026, 1860, 'G', 'en', 'free', 'published', FALSE,
    ARRAY['Priya Nair', 'James Callahan'],
    ARRAY['security', 'cdn', 'postgresql', 'architecture'],
    'https://images.unsplash.com/photo-1558494949-ef010cbdcc31?w=600&q=80',
    'https://images.unsplash.com/photo-1518770660439-4636190af475?w=1600&q=80',
    NOW() - INTERVAL '7 days'
  ),
  (
    'neon-suburbs',
    'Neon Suburbs',
    'Two night-shift audio engineers in 1999 stumble onto an unlicensed frequency broadcasting tomorrow''s weather and unsolved missing-person calls.',
    'movie', 2024, 5880, 'R', 'en', 'basic', 'published', FALSE,
    ARRAY['Lucas Meyer', 'Hannah Cho', 'Victor Alvarez'],
    ARRAY['retro', 'noir', 'mystery', 'radio'],
    'https://images.unsplash.com/photo-1514565131-fce0801e5785?w=600&q=80',
    'https://images.unsplash.com/photo-1477959858617-67f85cf4f1df?w=1600&q=80',
    NOW() - INTERVAL '45 days'
  ),
  (
    'foundry-of-stars',
    'Foundry of Stars',
    'Filmed over four years across Atacama and Mauna Kea, chronicling the engineers polishing forty-meter segmented telescope mirrors to nanometer precision.',
    'documentary', 2026, 4680, 'PG', 'en', 'premium', 'published', FALSE,
    ARRAY['Dr. Mateo Silva', 'Claire Beaumont'],
    ARRAY['astronomy', 'engineering', '4k', 'optics'],
    'https://images.unsplash.com/photo-1462331940025-496dfbfc7564?w=600&q=80',
    'https://images.unsplash.com/photo-1419242902214-272b3f66ee7a?w=1600&q=80',
    NOW() - INTERVAL '5 days'
  ),
  (
    'silent-harbor',
    'Silent Harbor',
    'After inheriting a bankrupt coastal ferry cooperative, a retired dispatcher confronts the town''s shifting economy while keeping the midnight crossing alive.',
    'drama', 2024, 6240, 'PG-13', 'en', 'basic', 'published', FALSE,
    ARRAY['Margaret Hayes', 'Daniel Ortiz'],
    ARRAY['coastal', 'family', 'indie', 'award'],
    'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=600&q=80',
    'https://images.unsplash.com/photo-1500375592092-40eb2168fd21?w=1600&q=80',
    NOW() - INTERVAL '60 days'
  ),
  (
    'adaptive-bitrate-masterclass',
    'Adaptive Bitrate & HLS Pipelines',
    'Practical walkthrough of GOP alignment, ABR ladder design, FFmpeg transcoding profiles, and idempotent job orchestration with dead-letter queues.',
    'short', 2026, 2100, 'G', 'en', 'basic', 'published', FALSE,
    ARRAY['Kenji Sato', 'Amara Diallo'],
    ARRAY['hls', 'ffmpeg', 'video', 'distributed-systems'],
    'https://images.unsplash.com/photo-1526374965328-7f61d4dc18c5?w=600&q=80',
    'https://images.unsplash.com/photo-1550751827-4bd374c3f58b?w=1600&q=80',
    NOW() - INTERVAL '3 days'
  ),
  (
    'red-dust-express',
    'Red Dust Express',
    'An autonomous freight train crossing the Martian Valles Marineris suffers a navigation fault halfway to Olympus Base, forcing two mechanics to improvise a manual override.',
    'movie', 2025, 5940, 'PG-13', 'en', 'premium', 'published', FALSE,
    ARRAY['Owen Brooks', 'Zara Haddad'],
    ARRAY['mars', 'action', 'sci-fi', 'trains'],
    'https://images.unsplash.com/photo-1614728894747-a83421e2b9c9?w=600&q=80',
    'https://images.unsplash.com/photo-1444703686981-a3abbc4d4fe3?w=1600&q=80',
    NOW() - INTERVAL '18 days'
  ),
  (
    'paper-automaton',
    'Paper Automaton',
    'A playful animated anthology exploring forgotten mechanical toys that wake up whenever the museum power grid switches to solar backup.',
    'animation', 2025, 1980, 'G', 'en', 'free', 'published', FALSE,
    ARRAY['Theo Bernard', 'Mei-Ling Wu'],
    ARRAY['animation', 'whimsical', 'museum'],
    'https://images.unsplash.com/photo-1509198397868-475647b2a1e5?w=600&q=80',
    'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?w=1600&q=80',
    NOW() - INTERVAL '27 days'
  ),
  (
    'midnight-archive-draft',
    'The Midnight Archive',
    'A draft documentary investigating early broadcast tape restoration vaults around the globe.',
    'documentary', 2026, 3600, 'PG', 'en', 'basic', 'draft', FALSE,
    ARRAY['Fiona Walsh'],
    ARRAY['archive', 'broadcast', 'history'],
    'https://images.unsplash.com/photo-1478720568477-152d9b164e26?w=600&q=80',
    'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?w=1600&q=80',
    NULL
  )
ON CONFLICT (slug) DO NOTHING;

-- Attach categories
INSERT INTO content_categories (content_id, category_id)
SELECT ct.id, c.id
FROM content_titles ct
JOIN categories c ON (
  (ct.slug = 'orbital-horizon' AND c.slug IN ('sci-fi', 'drama')) OR
  (ct.slug = 'glass-meridian' AND c.slug IN ('thriller', 'drama')) OR
  (ct.slug = 'arctic-signal' AND c.slug IN ('documentary')) OR
  (ct.slug = 'clockwork-lantern' AND c.slug IN ('animation')) OR
  (ct.slug = 'zero-trust-streaming' AND c.slug IN ('tech-talks', 'documentary')) OR
  (ct.slug = 'neon-suburbs' AND c.slug IN ('thriller', 'sci-fi')) OR
  (ct.slug = 'foundry-of-stars' AND c.slug IN ('documentary', 'sci-fi')) OR
  (ct.slug = 'silent-harbor' AND c.slug IN ('drama')) OR
  (ct.slug = 'adaptive-bitrate-masterclass' AND c.slug IN ('tech-talks')) OR
  (ct.slug = 'red-dust-express' AND c.slug IN ('sci-fi', 'thriller')) OR
  (ct.slug = 'paper-automaton' AND c.slug IN ('animation')) OR
  (ct.slug = 'midnight-archive-draft' AND c.slug IN ('documentary'))
)
ON CONFLICT DO NOTHING;
