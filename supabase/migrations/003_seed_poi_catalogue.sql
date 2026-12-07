-- Seed the initial Elixer POI catalogue domains for Stage 2 exploration.
-- These rows are exploratory growth domains (aspirations), not finalized commitments.
-- Stable UUIDs + ON CONFLICT make this migration safe to rerun without duplicates.

INSERT INTO public.poi_catalogue (
    id,
    name,
    description,
    category,
    is_active
)
VALUES
    (
        '860c0f14-7e47-5f11-83ef-b15064e7fdae',
        'Diet',
        'Explore and improve nutrition, eating habits and dietary consistency.',
        'Health & Wellness',
        TRUE
    ),
    (
        '1abdbde8-fb6d-5815-bce5-c47c39b73a13',
        'Sports',
        'Explore sports, athletic activities, movement and physical performance.',
        'Physical Development',
        TRUE
    ),
    (
        '759abce1-bb8a-5c75-8131-ab997466728b',
        'Self Learning',
        'Explore independent learning, new skills and continuous personal development.',
        'Knowledge Development',
        TRUE
    ),
    (
        'fd9ff314-0bdc-5420-80b9-d880dfe0b10a',
        'Physique',
        'Explore physical fitness, body composition, strength and overall physique goals.',
        'Physical Development',
        TRUE
    ),
    (
        'a0048224-e8b8-5070-94e6-518c6a9c6b19',
        'Psychology',
        'Explore emotional well-being, self-awareness, mindset and psychological development.',
        'Mental Development',
        TRUE
    ),
    (
        '11939299-ed13-5517-aad0-da616ac52378',
        'Academics',
        'Explore academic growth, structured study and educational achievement.',
        'Education',
        TRUE
    ),
    (
        'a7c3650d-c224-57c4-b876-a997a73d5e75',
        'Personal Finance',
        'Explore financial literacy, budgeting, saving and responsible financial habits.',
        'Financial Development',
        TRUE
    )
ON CONFLICT (id) DO UPDATE
SET
    name = EXCLUDED.name,
    description = EXCLUDED.description,
    category = EXCLUDED.category,
    is_active = EXCLUDED.is_active,
    updated_at = NOW();
