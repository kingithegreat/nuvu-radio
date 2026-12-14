-- Proof of rights submitted by the artist on upload and shown in /admin before approval.
alter table public.tracks
  add column if not exists rights_proof_type text,
  add column if not exists rights_proof_note text,
  add column if not exists rights_proof_url text,
  add column if not exists rights_signature text;
