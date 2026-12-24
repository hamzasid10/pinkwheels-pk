CREATE OR REPLACE FUNCTION public.guard_negotiated_offer() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r public.ride_requests; radius numeric;
BEGIN
 SELECT * INTO r FROM public.ride_requests WHERE id=NEW.ride_request_id;
 IF NOT r.negotiated THEN RETURN NEW; END IF;
 SELECT dispatch_radius_km INTO radius FROM public.app_settings LIMIT 1;
 IF NEW.driver_id=r.rider_id OR NOT EXISTS(
 SELECT 1 FROM public.drivers d JOIN public.profiles p ON p.id=d.user_id JOIN public.driver_locations l ON l.driver_id=d.user_id WHERE d.user_id=NEW.driver_id AND d.status='approved' AND d.online AND d.current_mode='driver' AND p.location_sharing AND NOT p.suspended AND (d.licence_expiry IS NULL OR d.licence_expiry>=current_date) AND l.updated_at>now()-interval '2 minutes'
 AND 6371*2*asin(sqrt(least(1.0,power(sin(radians(l.lat-r.pickup_lat)/2),2)+cos(radians(r.pickup_lat))*cos(radians(l.lat))*power(sin(radians(l.lng-r.pickup_lng)/2),2))))<=coalesce(radius,10)
 AND EXISTS(SELECT 1 FROM public.vehicles v WHERE v.driver_id=d.user_id AND v.kind=r.vehicle AND length(trim(v.reg_no))>0)
 AND NOT EXISTS(SELECT 1 FROM public.ride_requests a WHERE a.driver_id=d.user_id AND a.status IN ('driver_assigned','accepted','driver_arriving','arrived','ride_started','in_progress')) AND NOT EXISTS(SELECT 1 FROM public.pool_routes a WHERE a.driver_id=d.user_id AND a.status='started')) THEN RAISE EXCEPTION 'Driver is no longer nearby or available'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_negotiated_offer() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER validate_negotiated_quote BEFORE UPDATE OF quote_fare,counter_fare,negotiation_state ON public.ride_offers FOR EACH ROW EXECUTE FUNCTION public.guard_negotiated_offer();
CREATE OR REPLACE FUNCTION public.notify_rider_quote() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN
 IF NEW.quote_fare IS DISTINCT FROM OLD.quote_fare OR NEW.counter_fare IS DISTINCT FROM OLD.counter_fare OR NEW.negotiation_state IS DISTINCT FROM OLD.negotiation_state THEN UPDATE public.ride_requests SET updated_at=now() WHERE id=NEW.ride_request_id; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.notify_rider_quote() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER notify_negotiated_quote AFTER UPDATE OF quote_fare,counter_fare,negotiation_state ON public.ride_offers FOR EACH ROW EXECUTE FUNCTION public.notify_rider_quote();
CREATE OR REPLACE FUNCTION public.guard_negotiated_assignment() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE o public.ride_offers; agreed integer;
BEGIN
 IF NEW.negotiated AND NEW.status='accepted' AND OLD.status IN ('requested','searching','offered') THEN
  SELECT * INTO o FROM public.ride_offers WHERE ride_request_id=NEW.id AND driver_id=NEW.driver_id AND status='accepted';
  IF NOT FOUND THEN RAISE EXCEPTION 'An agreed driver quote is required'; END IF;
  agreed:=CASE WHEN o.negotiation_state='rider_countered' THEN o.counter_fare ELSE o.quote_fare END;
  IF agreed IS NULL OR NEW.fare<>agreed THEN RAISE EXCEPTION 'An agreed driver quote is required'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.driver_locations l WHERE l.driver_id=NEW.driver_id AND l.updated_at>now()-interval '2 minutes' AND 6371*2*asin(sqrt(least(1.0,power(sin(radians(l.lat-NEW.pickup_lat)/2),2)+cos(radians(NEW.pickup_lat))*cos(radians(l.lat))*power(sin(radians(l.lng-NEW.pickup_lng)/2),2))))<=coalesce((SELECT dispatch_radius_km FROM public.app_settings LIMIT 1),10)) THEN RAISE EXCEPTION 'Driver is no longer nearby'; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_negotiated_assignment() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER validate_negotiated_assignment BEFORE UPDATE ON public.ride_requests FOR EACH ROW EXECUTE FUNCTION public.guard_negotiated_assignment();
CREATE OR REPLACE FUNCTION public.guard_duplicate_negotiated_ride() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN
 IF NEW.negotiated THEN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.rider_id::text,0));
  IF EXISTS(SELECT 1 FROM public.ride_requests WHERE rider_id=NEW.rider_id AND status IN ('requested','searching','offered','driver_assigned','accepted','driver_arriving','arrived','ride_started','in_progress')) THEN RAISE EXCEPTION 'Finish or cancel your current ride first'; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_duplicate_negotiated_ride() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER prevent_duplicate_negotiated_ride BEFORE INSERT ON public.ride_requests FOR EACH ROW EXECUTE FUNCTION public.guard_duplicate_negotiated_ride();