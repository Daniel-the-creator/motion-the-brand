-- MOTION — Configure Oyo State 6 Delivery Zones & Active Ibadan Areas
-- All other Oyo zones, cities, LGAs, and neighbourhoods outside these 29 areas are set to inactive (Out of Coverage).

-- 1. Deactivate legacy Oyo zones so only Zone 1..6 remain active in Oyo State
update delivery_zones
set is_active = false
where code in ('oyo-core', 'oyo-mid', 'oyo-far');

-- 2. Upsert the 6 active Oyo State delivery zones
insert into delivery_zones (code, name, description, delivery_fee, eta_text, is_active, sort_order) values
  ('oyo-z1', 'Zone 1 – Very close', 'Apata, Odo Ona', 2000, '1–2 working days', true, 1),
  ('oyo-z2', 'Zone 2 – Nearby', 'Challenge, New Garage, Ring Road, Oluyole Estate, Elebu', 2500, '1–2 working days', true, 2),
  ('oyo-z3', 'Zone 3 – Moderate', 'Dugbe, Molete, Oke Ado, Mokola, Oja Oba', 4000, '2–3 working days', true, 3),
  ('oyo-z4', 'Zone 4 – Far', 'Bodija, UI, Agbowo, Sango, Eleyele, Ologuneru', 5500, '2–3 working days', true, 4),
  ('oyo-z5', 'Zone 5 – Very far', 'Akobo, General Gas, Bashorun, Olodo, Iwo Road', 6000, '2–3 working days', true, 5),
  ('oyo-z6', 'Zone 6 – Extreme', 'Ojoo, Moniya, Akinyele, Apete, Ajibode, Egbeda', 7000, '2–3 working days', true, 6)
on conflict (code) do update
set
  name = excluded.name,
  description = excluded.description,
  delivery_fee = excluded.delivery_fee,
  eta_text = excluded.eta_text,
  is_active = excluded.is_active,
  sort_order = excluded.sort_order;

-- Point Oyo state default_zone_id to Zone 1
update delivery_states
set
  is_active = true,
  default_zone_id = (select id from delivery_zones where code = 'oyo-z1' limit 1)
where country = 'Nigeria' and name = 'Oyo';

-- 3. Set all Oyo cities to out-of-coverage except Ibadan
update delivery_cities c
set
  is_active = (c.name = 'Ibadan'),
  default_zone_id = case
    when c.name = 'Ibadan' then (select id from delivery_zones where code = 'oyo-z1' limit 1)
    else (select id from delivery_zones where code = 'out-of-coverage' limit 1)
  end
from delivery_states s
where c.state_id = s.id and s.country = 'Nigeria' and s.name = 'Oyo';

-- 4. Set all 33 Oyo LGAs to out-of-coverage except the 10 active Ibadan LGAs covering Zones 1–6
update delivery_lgas l
set
  is_active = (l.name in (
    'Akinyele', 'Egbeda', 'Ibadan North', 'Ibadan North-East', 'Ibadan North-West',
    'Ibadan South-East', 'Ibadan South-West', 'Ido', 'Lagelu', 'Oluyole'
  )),
  default_zone_id = case
    when l.name in (
      'Akinyele', 'Egbeda', 'Ibadan North', 'Ibadan North-East', 'Ibadan North-West',
      'Ibadan South-East', 'Ibadan South-West', 'Ido', 'Lagelu', 'Oluyole'
    ) then (select id from delivery_zones where code = 'oyo-z1' limit 1)
    else (select id from delivery_zones where code = 'out-of-coverage' limit 1)
  end
from delivery_states s
where l.state_id = s.id and s.country = 'Nigeria' and s.name = 'Oyo';

-- Ensure all 10 active Ibadan LGAs are linked to Ibadan city
insert into delivery_city_lgas (city_id, lga_id)
select c.id, l.id
from delivery_states s
join delivery_cities c on c.state_id = s.id and c.name = 'Ibadan'
join delivery_lgas l on l.state_id = s.id and l.name in (
  'Akinyele', 'Egbeda', 'Ibadan North', 'Ibadan North-East', 'Ibadan North-West',
  'Ibadan South-East', 'Ibadan South-West', 'Ido', 'Lagelu', 'Oluyole'
)
where s.country = 'Nigeria' and s.name = 'Oyo'
on conflict do nothing;

-- 5. Mark ALL existing Oyo neighbourhoods out of coverage first
update delivery_neighbourhoods n
set is_active = false
from delivery_states s
where n.state_id = s.id and s.country = 'Nigeria' and s.name = 'Oyo';

-- 6. Seed & activate ONLY the exact 29 Oyo areas across Zones 1–6 under their genuine Ibadan LGAs
insert into delivery_neighbourhoods (state_id, city_id, lga_id, name, zone_id, delivery_fee, eta_text, is_active, sort_order)
select
  s.id,
  c.id,
  l.id,
  v.area_name,
  z.id,
  v.fee,
  z.eta_text,
  true,
  v.sort_order
from (values
  -- Zone 1 – Very close (₦2,000)
  ('Ido', 'Apata', 'oyo-z1', 2000, 10),
  ('Ibadan South-West', 'Odo Ona', 'oyo-z1', 2000, 20),

  -- Zone 2 – Nearby (₦2,500)
  ('Oluyole', 'Challenge', 'oyo-z2', 2500, 30),
  ('Oluyole', 'New Garage', 'oyo-z2', 2500, 40),
  ('Oluyole', 'Ring Road', 'oyo-z2', 2500, 50),
  ('Oluyole', 'Oluyole Estate', 'oyo-z2', 2500, 60),
  ('Ido', 'Elebu', 'oyo-z2', 2500, 70),

  -- Zone 3 – Moderate (₦4,000)
  ('Ibadan South-West', 'Dugbe', 'oyo-z3', 4000, 80),
  ('Ibadan South-West', 'Molete', 'oyo-z3', 4000, 90),
  ('Ibadan South-West', 'Oke Ado', 'oyo-z3', 4000, 100),
  ('Ibadan North', 'Mokola', 'oyo-z3', 4000, 110),
  ('Ibadan South-East', 'Oja Oba', 'oyo-z3', 4000, 120),

  -- Zone 4 – Far (₦5,500)
  ('Ibadan North', 'Bodija', 'oyo-z4', 5500, 130),
  ('Ibadan North', 'UI', 'oyo-z4', 5500, 140),
  ('Ibadan North', 'Agbowo', 'oyo-z4', 5500, 150),
  ('Ibadan North', 'Sango', 'oyo-z4', 5500, 160),
  ('Ibadan North-West', 'Eleyele', 'oyo-z4', 5500, 170),
  ('Ido', 'Ologuneru', 'oyo-z4', 5500, 180),

  -- Zone 5 – Very far (₦6,000)
  ('Lagelu', 'Akobo', 'oyo-z5', 6000, 190),
  ('Lagelu', 'General Gas', 'oyo-z5', 6000, 200),
  ('Ibadan North-East', 'Bashorun', 'oyo-z5', 6000, 210),
  ('Egbeda', 'Olodo', 'oyo-z5', 6000, 220),
  ('Ibadan North-East', 'Iwo Road', 'oyo-z5', 6000, 230),

  -- Zone 6 – Extreme (₦7,000)
  ('Akinyele', 'Ojoo', 'oyo-z6', 7000, 240),
  ('Akinyele', 'Moniya', 'oyo-z6', 7000, 250),
  ('Akinyele', 'Akinyele', 'oyo-z6', 7000, 260),
  ('Ido', 'Apete', 'oyo-z6', 7000, 270),
  ('Akinyele', 'Ajibode', 'oyo-z6', 7000, 280),
  ('Egbeda', 'Egbeda', 'oyo-z6', 7000, 290)
) as v(lga_name, area_name, zone_code, fee, sort_order)
join delivery_states s on s.country = 'Nigeria' and s.name = 'Oyo'
join delivery_cities c on c.state_id = s.id and c.name = 'Ibadan'
join delivery_lgas l on l.state_id = s.id and l.name = v.lga_name
join delivery_zones z on z.code = v.zone_code
on conflict (city_id, lga_id, name) do update
set
  zone_id = excluded.zone_id,
  delivery_fee = excluded.delivery_fee,
  eta_text = excluded.eta_text,
  is_active = true,
  sort_order = excluded.sort_order;
