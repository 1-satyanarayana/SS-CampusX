-- 008_storage_buckets.sql
-- Private & Public Supabase Storage Buckets and Storage Policies

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
    (
        'materials-private',
        'materials-private',
        FALSE,
        52428800,
        ARRAY['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation']
    ),
    (
        'question-media',
        'question-media',
        FALSE,
        10485760,
        ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']
    ),
    (
        'org-logos',
        'org-logos',
        TRUE,
        5242880,
        ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']
    ),
    (
        'exports-private',
        'exports-private',
        FALSE,
        52428800,
        ARRAY['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/csv']
    )
ON CONFLICT (id) DO NOTHING;

-- Storage access policies: only service role or authenticated users matching org prefix can access private objects
DROP POLICY IF EXISTS "org_logos_public_read" ON storage.objects;
CREATE POLICY "org_logos_public_read"
ON storage.objects FOR SELECT
USING (bucket_id = 'org-logos');

DROP POLICY IF EXISTS "materials_private_org_read" ON storage.objects;
CREATE POLICY "materials_private_org_read"
ON storage.objects FOR SELECT
TO authenticated
USING (
    bucket_id IN ('materials-private', 'question-media', 'exports-private')
    AND (storage.foldername(name))[1] = (
        SELECT p.organization_id::text FROM public.profiles p WHERE p.id = auth.uid()
    )
);
