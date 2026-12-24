ALTER TABLE public.ride_requests ADD COLUMN recommended_fare integer;
COMMENT ON COLUMN public.ride_requests.recommended_fare IS 'Server-calculated recommendation snapshot; immutable during negotiation.';
CREATE FUNCTION public.negotiation_fare_min(_recommended integer, _minimum integer) RETURNS integer LANGUAGE sql IMMUTABLE SET search_path=public AS $$ SELECT greatest(1,_minimum,ceil(_recommended::numeric*0.8)::integer) $$;
CREATE FUNCTION public.negotiation_fare_max(_recommended integer) RETURNS integer LANGUAGE sql IMMUTABLE SET search_path=public AS $$ SELECT least(2147483647::numeric,floor(_recommended::numeric*1.2))::integer $$;
REVOKE ALL ON FUNCTION public.negotiation_fare_min(integer,integer),public.negotiation_fare_max(integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.negotiation_fare_min(integer,integer),public.negotiation_fare_max(integer) TO authenticated,service_role;
CREATE FUNCTION public.guard_negotiation_fare_bounds() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE reference integer; lower_fare integer; upper_fare integer; configured_min integer;
BEGIN
 IF TG_OP='INSERT' THEN NEW.recommended_fare:=NEW.fare;
 ELSE NEW.recommended_fare:=coalesce(OLD.recommended_fare,CASE WHEN OLD.negotiated AND OLD.status IN ('requested','searching','offered') THEN OLD.fare END); END IF;
 IF NOT NEW.negotiated THEN RETURN NEW; END IF;
 reference:=coalesce(NEW.recommended_fare,NEW.fare);
 SELECT min_fare INTO configured_min FROM public.fare_settings WHERE vehicle=NEW.vehicle;
 lower_fare:=public.negotiation_fare_min(reference,coalesce(configured_min,reference));
 upper_fare:=public.negotiation_fare_max(reference);
 IF TG_OP='INSERT' OR NEW.proposed_fare IS DISTINCT FROM OLD.proposed_fare THEN
  IF NEW.proposed_fare IS NULL OR NEW.proposed_fare<lower_fare OR NEW.proposed_fare>upper_fare THEN RAISE EXCEPTION 'Offer must be between PKR % and PKR % (20%% fare limit)',lower_fare,upper_fare; END IF;
 END IF;
 IF TG_OP='UPDATE' AND NEW.status='accepted' AND OLD.status IN ('requested','searching','offered') THEN
  IF NEW.fare<lower_fare OR NEW.fare>upper_fare THEN RAISE EXCEPTION 'Agreed fare must be between PKR % and PKR % (20%% fare limit)',lower_fare,upper_fare; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER zz_negotiation_fare_bounds BEFORE INSERT OR UPDATE ON public.ride_requests FOR EACH ROW EXECUTE FUNCTION public.guard_negotiation_fare_bounds();
CREATE FUNCTION public.guard_offer_fare_bounds() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r public.ride_requests; lower_fare integer; upper_fare integer; configured_min integer;
BEGIN
 SELECT * INTO r FROM public.ride_requests WHERE id=NEW.ride_request_id;
 IF NOT r.negotiated THEN RETURN NEW; END IF;
 SELECT min_fare INTO configured_min FROM public.fare_settings WHERE vehicle=r.vehicle;
 lower_fare:=public.negotiation_fare_min(coalesce(r.recommended_fare,r.fare),coalesce(configured_min,r.fare));
 upper_fare:=public.negotiation_fare_max(coalesce(r.recommended_fare,r.fare));
 IF NEW.negotiation_state='driver_quoted' OR (TG_OP='INSERT' AND NEW.quote_fare IS NOT NULL) OR (TG_OP='UPDATE' AND NEW.quote_fare IS DISTINCT FROM OLD.quote_fare) THEN
  IF NEW.quote_fare IS NULL OR NEW.quote_fare<lower_fare OR NEW.quote_fare>upper_fare THEN RAISE EXCEPTION 'Driver quote must be between PKR % and PKR % (20%% fare limit)',lower_fare,upper_fare; END IF;
 END IF;
 IF NEW.negotiation_state='rider_countered' OR (TG_OP='INSERT' AND NEW.counter_fare IS NOT NULL) OR (TG_OP='UPDATE' AND NEW.counter_fare IS DISTINCT FROM OLD.counter_fare AND NEW.counter_fare IS NOT NULL) THEN
  IF NEW.counter_fare IS NULL OR NEW.counter_fare<lower_fare OR NEW.counter_fare>upper_fare THEN RAISE EXCEPTION 'Rider counter must be between PKR % and PKR % (20%% fare limit)',lower_fare,upper_fare; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER zz_offer_fare_bounds BEFORE INSERT OR UPDATE ON public.ride_offers FOR EACH ROW EXECUTE FUNCTION public.guard_offer_fare_bounds();
REVOKE ALL ON FUNCTION public.guard_negotiation_fare_bounds(),public.guard_offer_fare_bounds() FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.driver_offer_fare_limits() RETURNS TABLE(offer_id uuid,recommended_fare integer,minimum_fare integer,maximum_fare integer) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT o.id,coalesce(r.recommended_fare,r.fare),public.negotiation_fare_min(coalesce(r.recommended_fare,r.fare),coalesce(f.min_fare,r.fare)),public.negotiation_fare_max(coalesce(r.recommended_fare,r.fare))
 FROM public.ride_offers o JOIN public.ride_requests r ON r.id=o.ride_request_id JOIN public.drivers d ON d.user_id=o.driver_id LEFT JOIN public.fare_settings f ON f.vehicle=r.vehicle
 WHERE o.driver_id=auth.uid() AND o.status='pending' AND o.expires_at>now() AND r.status IN ('requested','searching','offered') AND r.created_at>now()-interval '5 minutes' AND d.status='approved' AND d.online AND d.current_mode='driver'
$$;
REVOKE ALL ON FUNCTION public.driver_offer_fare_limits() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.driver_offer_fare_limits() TO authenticated,service_role;