-- ==============================================================================
-- Migration 114: Update scrap.view Permission Display Label & Description
-- ==============================================================================
-- Why:
--   Align the Thai permission name and description for `scrap.view` in
--   public.permissions (displayed in Roles & Permissions UI) with the updated
--   `/scrap` menu and page title ("ของเสียหาย/ซ่อมไม่ได้"), without altering
--   the permission code (`scrap.view`), resource, action, category, or grants.
--
-- Reversibility:
--   Re-run the `INSERT INTO public.permissions ... ON CONFLICT (code) DO UPDATE`
--   block from Migration 90 (`90_add_scrap_view_permission.sql`).
-- ==============================================================================

BEGIN;

UPDATE public.permissions
SET name = 'ดูรายการของเสียหาย/ซ่อมไม่ได้',
    description = 'สิทธิ์เข้าถึงหน้ารวมศูนย์ของเสียและพัสดุชำรุด (Scrap & Salvage)'
WHERE code = 'scrap.view'
  AND (
    name IS DISTINCT FROM 'ดูรายการของเสียหาย/ซ่อมไม่ได้'
    OR description IS DISTINCT FROM 'สิทธิ์เข้าถึงหน้ารวมศูนย์ของเสียและพัสดุชำรุด (Scrap & Salvage)'
  );

COMMIT;
