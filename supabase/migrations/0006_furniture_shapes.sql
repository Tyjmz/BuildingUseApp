alter table public.furniture_catalog_items
  drop constraint if exists furniture_catalog_items_shape_check;

alter table public.furniture_catalog_items
  add constraint furniture_catalog_items_shape_check
  check (shape in (
    'rectangle', 'square', 'circle', 'oval', 'triangle', 'L-shape',
    'U-shape', 'arc', 'bench', 'workstation-cluster', 'cog', 'star'
  ));
