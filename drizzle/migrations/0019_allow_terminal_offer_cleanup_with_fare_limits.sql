CREATE OR REPLACE FUNCTION public.guard_offer_fare_bounds() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r public.ride_requests; lower_fare integer; upper_fare integer; configured_min integer;
BEGIN
 IF NEW.status IN ('declined','expired') THEN RETURN NEW; END IF;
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