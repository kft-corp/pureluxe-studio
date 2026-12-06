-- Team connector login is a Studio RBAC grant, not a hardcoded role name.
-- Admin can allow or deny a role from Team → Role permissions.
-- Apply after 043.

INSERT INTO public.studio_permissions (slug, module, action, label, description, sort_order)
VALUES
  (
    'team_mcp.read',
    'team_mcp',
    'read',
    'Use team connector',
    'Sign in to the team MCP door. Tool access still follows the role''s other Studio grants.',
    140
  )
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.studio_role_permissions (role_slug, permission_slug)
SELECT r.slug, p.slug
FROM public.studio_roles r
CROSS JOIN public.studio_permissions p
WHERE r.slug IN ('super_admin', 'admin', 'advisor')
  AND p.slug = 'team_mcp.read'
  AND p.active = true
  AND EXISTS (
    SELECT 1 FROM public.studio_roles existing WHERE existing.slug = r.slug
  )
ON CONFLICT DO NOTHING;

-- Identity-only roles never receive team connector login.
DELETE FROM public.studio_role_permissions
WHERE permission_slug = 'team_mcp.read'
  AND role_slug IN ('client', 'client_assistant', 'partner', 'companion');
