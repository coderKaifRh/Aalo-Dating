-- Seed Interests Catalog
INSERT INTO public.interests (slug, label, category) VALUES
  ('travel', 'Travel', 'Lifestyle'),
  ('photography', 'Photography', 'Creative'),
  ('coffee', 'Specialty Coffee', 'Food & Drink'),
  ('street-food', 'Street Food', 'Food & Drink'),
  ('cricket', 'Cricket', 'Sports'),
  ('football', 'Football', 'Sports'),
  ('music', 'Live Music', 'Arts'),
  ('books', 'Reading', 'Culture'),
  ('cooking', 'Cooking', 'Food & Drink'),
  ('technology', 'Technology', 'Interests'),
  ('fitness', 'Fitness & Gym', 'Wellness'),
  ('hiking', 'Hiking & Nature', 'Outdoors'),
  ('cinema', 'Cinema & Films', 'Arts'),
  ('art', 'Art & Museums', 'Creative'),
  ('gaming', 'Gaming', 'Interests'),
  ('volunteering', 'Volunteering', 'Community'),
  ('tea', 'Chai & Tea', 'Food & Drink'),
  ('yoga', 'Yoga & Mindfulness', 'Wellness'),
  ('cycling', 'Cycling', 'Outdoors'),
  ('entrepreneurship', 'Startups', 'Career')
ON CONFLICT (slug) DO NOTHING;
