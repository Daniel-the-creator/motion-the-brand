-- MOTION — Update Active Delivery Coverage:
-- Active states: Oyo (full Ibadan neighbourhoods ₦1,500–₦4,500), plus single ₦6,000 Driver Pickup Hubs in Lagos, Ogun, and Osun.
-- All other 33 Nigerian states are set to On Quote (WhatsApp / Snapchat) until activated in Admin.

-- 1. Update South-West Driver Hub zone to ₦6,000 and clarify quote zone label
update delivery_zones
set
  name = 'South-West Driver Hub (Lagos, Ogun & Osun)',
  description = 'Single designated driver pickup hub per state for orders dispatched from Ibadan',
  delivery_fee = 6000,
  eta_text = '2–4 working days',
  is_active = true
where code = 'sw-regional';

update delivery_zones
set
  name = 'Delivery on Quote (WhatsApp / Snapchat)',
  description = 'Contact MOTION on WhatsApp or Snapchat for a custom courier quote',
  delivery_fee = 0,
  eta_text = 'Quote via WhatsApp or Snapchat',
  is_active = false
where code = 'out-of-coverage';

-- 2. Activate ONLY Oyo, Lagos, Ogun, and Osun; mark all other 33 states inactive (On Quote)
update delivery_states
set
  is_active = (name in ('Oyo', 'Lagos', 'Ogun', 'Osun')),
  default_zone_id = case
    when name = 'Oyo' then (select id from delivery_zones where code = 'oyo-far' limit 1)
    when name in ('Lagos', 'Ogun', 'Osun') then (select id from delivery_zones where code = 'sw-regional' limit 1)
    else (select id from delivery_zones where code = 'out-of-coverage' limit 1)
  end;

-- 3. Deactivate all cities, LGAs, and neighbourhoods outside Oyo, Lagos, Ogun, and Osun
update delivery_cities c
set is_active = false
from delivery_states s
where c.state_id = s.id and s.name not in ('Oyo', 'Lagos', 'Ogun', 'Osun');

update delivery_lgas l
set is_active = false
from delivery_states s
where l.state_id = s.id and s.name not in ('Oyo', 'Lagos', 'Ogun', 'Osun');

update delivery_neighbourhoods n
set is_active = false
from delivery_states s
where n.state_id = s.id and s.name not in ('Oyo', 'Lagos', 'Ogun', 'Osun');

-- 4. Reset Lagos, Ogun, and Osun to each have ONE designated ₦6,000 Driver Pickup Hub
--    (Admin can reactivate additional cities/LGAs/areas anytime from Admin -> Delivery Locations.)
update delivery_cities c
set is_active = false
from delivery_states s
where c.state_id = s.id and s.name in ('Lagos', 'Ogun', 'Osun');

update delivery_lgas l
set is_active = false
from delivery_states s
where l.state_id = s.id and s.name in ('Lagos', 'Ogun', 'Osun');

update delivery_neighbourhoods n
set is_active = false
from delivery_states s
where n.state_id = s.id and s.name in ('Lagos', 'Ogun', 'Osun');

-- Activate genuine Driver Hub Cities (1 per state)
insert into delivery_cities (state_id, name, is_active, sort_order, default_zone_id)
select s.id, v.city_name, true, 0, z.id
from (values
  ('Lagos', 'Sango / Abule-Egba (Driver Hub)'),
  ('Ogun', 'Abeokuta (Kuto Driver Hub)'),
  ('Osun', 'Osogbo (Olaiya Driver Hub)')
) as v(state_name, city_name)
join delivery_states s on s.country = 'Nigeria' and s.name = v.state_name
left join delivery_zones z on z.code = 'sw-regional'
on conflict (state_id, name) do update
set is_active = true, sort_order = 0, default_zone_id = excluded.default_zone_id;

-- Activate each hub's genuine LGA
update delivery_lgas l
set is_active = true, default_zone_id = (select id from delivery_zones where code = 'sw-regional' limit 1)
from delivery_states s
where l.state_id = s.id
  and (
    (s.name = 'Lagos' and l.name = 'Ifako-Ijaiye')
    or (s.name = 'Ogun' and l.name = 'Abeokuta South')
    or (s.name = 'Osun' and l.name = 'Osogbo')
  );

-- Link each Driver Hub City to its exact genuine LGA
insert into delivery_city_lgas (city_id, lga_id)
select c.id, l.id
from (values
  ('Lagos', 'Sango / Abule-Egba (Driver Hub)', 'Ifako-Ijaiye'),
  ('Ogun', 'Abeokuta (Kuto Driver Hub)', 'Abeokuta South'),
  ('Osun', 'Osogbo (Olaiya Driver Hub)', 'Osogbo')
) as v(state_name, city_name, lga_name)
join delivery_states s on s.country = 'Nigeria' and s.name = v.state_name
join delivery_cities c on c.state_id = s.id and c.name = v.city_name
join delivery_lgas l on l.state_id = s.id and l.name = v.lga_name
on conflict do nothing;

-- Seed & activate the single ₦6,000 Driver Pickup Point per state
insert into delivery_neighbourhoods (state_id, city_id, lga_id, name, zone_id, delivery_fee, eta_text, is_active, sort_order)
select s.id, c.id, l.id, v.area_name, z.id, 6000, '2–4 working days', true, 1
from (values
  ('Lagos', 'Sango / Abule-Egba (Driver Hub)', 'Ifako-Ijaiye', 'Sango / Abule-Egba Driver Pickup Point'),
  ('Ogun', 'Abeokuta (Kuto Driver Hub)', 'Abeokuta South', 'Kuto Park Driver Pickup Point'),
  ('Osun', 'Osogbo (Olaiya Driver Hub)', 'Osogbo', 'Olaiya Park Driver Pickup Point')
) as v(state_name, city_name, lga_name, area_name)
join delivery_states s on s.country = 'Nigeria' and s.name = v.state_name
join delivery_cities c on c.state_id = s.id and c.name = v.city_name
join delivery_lgas l on l.state_id = s.id and l.name = v.lga_name
left join delivery_zones z on z.code = 'sw-regional'
on conflict (city_id, lga_id, name) do update
set zone_id = excluded.zone_id, delivery_fee = 6000, eta_text = '2–4 working days', is_active = true, sort_order = 1;
