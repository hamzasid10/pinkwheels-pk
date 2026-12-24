ALTER TABLE public.ride_requests ADD COLUMN negotiated boolean NOT NULL DEFAULT false, ADD COLUMN proposed_fare integer CHECK (proposed_fare > 0);
ALTER TABLE public.ride_offers ADD COLUMN quote_fare integer CHECK(quote_fare > 0), ADD COLUMN counter_fare integer CHECK(counter_fare > 0), ADD COLUMN negotiation_state text NOT NULL DEFAULT 'awaiting_driver' CHECK(negotiation_state IN ('awaiting_driver','driver_quoted','rider_countered'));
CREATE OR REPLACE FUNCTION public.ride_fare_before_insert() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE f public.fare_settings;
BEGIN
 SELECT * INTO f FROM public.fare_settings WHERE vehicle=NEW.vehicle;
 IF NEW.negotiated AND (NOT FOUND OR NEW.distance_km IS NULL OR NEW.distance_km<=0 OR NEW.duration_min IS NULL OR NEW.duration_min<0) THEN RAISE EXCEPTION 'A valid route and configured fares are required'; END IF;
 IF NEW.distance_km IS NOT NULL THEN
  IF NOT FOUND THEN RAISE EXCEPTION 'Fares for this vehicle are not set yet'; END IF;
  NEW.fare:=greatest(f.min_fare,round((f.base_fare+f.per_km*NEW.distance_km+f.per_min*coalesce(NEW.duration_min,0))/10.0)*10)::integer;
 END IF;
 IF NEW.negotiated THEN
  NEW.proposed_fare:=coalesce(NEW.proposed_fare,NEW.fare);
  IF NEW.proposed_fare<greatest(f.min_fare,1) THEN RAISE EXCEPTION 'Offer is below the configured minimum fare'; END IF;
 ELSE NEW.proposed_fare:=NULL; END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.assign_quoted_ride_internal(_offer uuid,_fare integer) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE o public.ride_offers; r public.ride_requests; d public.drivers; v public.vehicles;
BEGIN
 SELECT * INTO o FROM public.ride_offers WHERE id=_offer;
 IF NOT FOUND THEN RAISE EXCEPTION 'Offer unavailable'; END IF;
 SELECT * INTO r FROM public.ride_requests WHERE id=o.ride_request_id FOR UPDATE;
 SELECT * INTO d FROM public.drivers WHERE user_id=o.driver_id FOR UPDATE;
 SELECT * INTO o FROM public.ride_offers WHERE id=_offer FOR UPDATE;
 IF o.status<>'pending' OR o.expires_at<=now() OR r.created_at<=now()-interval '5 minutes' OR r.status NOT IN ('requested','searching','offered') THEN RAISE EXCEPTION 'Offer expired or ride already assigned'; END IF;
 IF d.status<>'approved' OR NOT d.online OR d.current_mode<>'driver' OR EXISTS(SELECT 1 FROM public.profiles WHERE id=d.user_id AND (suspended OR NOT location_sharing)) OR (d.licence_expiry IS NOT NULL AND d.licence_expiry<current_date) THEN RAISE EXCEPTION 'Driver is no longer eligible'; END IF;
 IF EXISTS(SELECT 1 FROM public.ride_requests WHERE driver_id=d.user_id AND status IN ('driver_assigned','accepted','driver_arriving','arrived','ride_started','in_progress')) OR EXISTS(SELECT 1 FROM public.pool_routes WHERE driver_id=d.user_id AND status='started') THEN RAISE EXCEPTION 'Driver has an active trip'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.driver_locations WHERE driver_id=d.user_id AND updated_at>now()-interval '2 minutes') THEN RAISE EXCEPTION 'Driver location is out of date'; END IF;
 SELECT * INTO v FROM public.vehicles WHERE driver_id=d.user_id AND kind=r.vehicle AND length(trim(reg_no))>0 ORDER BY created_at LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'Matching vehicle required'; END IF;
 IF _fare IS NULL OR _fare<greatest(1,coalesce((SELECT min_fare FROM public.fare_settings WHERE vehicle=r.vehicle),2147483647)) THEN RAISE EXCEPTION 'Fare below configured minimum'; END IF;
 UPDATE public.ride_offers SET status='accepted',responded_at=now() WHERE id=o.id;
 UPDATE public.ride_requests SET status='accepted',fare=_fare,driver_id=d.user_id,driver_name=split_part(d.full_name,' ',1),driver_phone=d.phone,driver_vehicle=v.make_model,driver_plate=v.reg_no,driver_rating=CASE WHEN EXISTS(SELECT 1 FROM public.ratings WHERE driver_id=d.user_id) OR EXISTS(SELECT 1 FROM public.pool_ratings WHERE driver_id=d.user_id) THEN d.rating ELSE NULL END WHERE id=r.id;
 UPDATE public.ride_offers SET status='expired',responded_at=now() WHERE status='pending' AND (ride_request_id=r.id OR driver_id=d.user_id);
 RETURN r.id;
END $$;
REVOKE ALL ON FUNCTION public.assign_quoted_ride_internal(uuid,integer) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.negotiate_ride_offer(_offer uuid,_action text,_fare integer DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE o public.ride_offers; r public.ride_requests; d public.drivers; amount integer;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 SELECT * INTO o FROM public.ride_offers WHERE id=_offer;
 IF NOT FOUND THEN RAISE EXCEPTION 'Offer unavailable'; END IF;
 SELECT * INTO r FROM public.ride_requests WHERE id=o.ride_request_id FOR UPDATE;
 IF auth.uid()<>o.driver_id AND auth.uid()<>r.rider_id THEN RAISE EXCEPTION 'Offer unavailable'; END IF;
 SELECT * INTO d FROM public.drivers WHERE user_id=o.driver_id FOR UPDATE;
 SELECT * INTO o FROM public.ride_offers WHERE id=_offer FOR UPDATE;
 IF NOT r.negotiated OR o.status<>'pending' OR o.expires_at<=now() OR r.created_at<=now()-interval '5 minutes' OR r.status NOT IN ('requested','searching','offered') THEN RAISE EXCEPTION 'Offer expired or unavailable'; END IF;
 IF EXISTS(SELECT 1 FROM public.profiles WHERE id=r.rider_id AND suspended) THEN RAISE EXCEPTION 'Account suspended'; END IF;
 IF d.status<>'approved' OR NOT d.online OR d.current_mode<>'driver' OR EXISTS(SELECT 1 FROM public.profiles WHERE id=d.user_id AND (suspended OR NOT location_sharing)) OR (d.licence_expiry IS NOT NULL AND d.licence_expiry<current_date) THEN RAISE EXCEPTION 'Driver is no longer eligible'; END IF;
 IF _action IN ('driver_quote','rider_counter') THEN
  IF (_action='driver_quote' AND auth.uid()<>o.driver_id) OR (_action='rider_counter' AND (auth.uid()<>r.rider_id OR o.negotiation_state<>'driver_quoted')) THEN RAISE EXCEPTION 'This action is not available'; END IF;
  amount:=coalesce(_fare,CASE WHEN _action='driver_quote' THEN r.proposed_fare END);
  IF amount IS NULL OR amount<greatest(1,coalesce((SELECT min_fare FROM public.fare_settings WHERE vehicle=r.vehicle),2147483647)) THEN RAISE EXCEPTION 'Fare below configured minimum'; END IF;
  UPDATE public.ride_offers SET quote_fare=CASE WHEN _action='driver_quote' THEN amount ELSE quote_fare END,counter_fare=CASE WHEN _action='rider_counter' THEN amount ELSE NULL END,negotiation_state=CASE WHEN _action='driver_quote' THEN 'driver_quoted' ELSE 'rider_countered' END,expires_at=least(now()+interval '60 seconds',r.created_at+interval '5 minutes') WHERE id=o.id;
 ELSIF _action='rider_accept' THEN
  IF auth.uid()<>r.rider_id OR o.negotiation_state<>'driver_quoted' THEN RAISE EXCEPTION 'A current driver quote is required'; END IF;
  IF _fare IS NULL OR _fare<>o.quote_fare THEN RAISE EXCEPTION 'Quote changed; review the latest fare'; END IF;
  RETURN public.assign_quoted_ride_internal(o.id,o.quote_fare);
 ELSIF _action='driver_accept_counter' THEN
  IF auth.uid()<>o.driver_id OR o.negotiation_state<>'rider_countered' THEN RAISE EXCEPTION 'A current rider counter is required'; END IF;
  IF _fare IS NULL OR _fare<>o.counter_fare THEN RAISE EXCEPTION 'Counter changed; review the latest fare'; END IF;
  RETURN public.assign_quoted_ride_internal(o.id,o.counter_fare);
 ELSIF _action='decline' THEN
  UPDATE public.ride_offers SET status='declined',responded_at=now() WHERE id=o.id;
  PERFORM public.dispatch_ride_internal(r.id);
 ELSE RAISE EXCEPTION 'Unknown action'; END IF;
 RETURN r.id;
END $$;
REVOKE ALL ON FUNCTION public.negotiate_ride_offer(uuid,text,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.negotiate_ride_offer(uuid,text,integer) TO authenticated;
CREATE OR REPLACE FUNCTION public.rider_driver_quotes(_ride uuid) RETURNS TABLE(id uuid,driver_id uuid,driver_name text,driver_rating numeric,vehicle_name text,pickup_distance_km numeric,quote_fare integer,counter_fare integer,negotiation_state text,expires_at timestamptz) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT o.id,d.user_id,split_part(d.full_name,' ',1),CASE WHEN EXISTS(SELECT 1 FROM public.ratings WHERE driver_id=d.user_id) OR EXISTS(SELECT 1 FROM public.pool_ratings WHERE driver_id=d.user_id) THEN d.rating ELSE NULL END,v.make_model,o.pickup_distance_km,o.quote_fare,o.counter_fare,o.negotiation_state,o.expires_at
 FROM public.ride_offers o JOIN public.ride_requests r ON r.id=o.ride_request_id JOIN public.drivers d ON d.user_id=o.driver_id JOIN public.profiles p ON p.id=d.user_id
 JOIN LATERAL(SELECT make_model FROM public.vehicles WHERE driver_id=d.user_id AND kind=r.vehicle AND length(trim(reg_no))>0 ORDER BY created_at LIMIT 1) v ON true
 WHERE r.id=_ride AND r.rider_id=auth.uid() AND r.negotiated AND r.status IN ('requested','searching','offered') AND r.created_at>now()-interval '5 minutes' AND o.status='pending' AND o.expires_at>now() AND o.negotiation_state IN ('driver_quoted','rider_countered') AND d.status='approved' AND d.online AND d.current_mode='driver' AND p.location_sharing AND NOT p.suspended AND (d.licence_expiry IS NULL OR d.licence_expiry>=current_date)
 ORDER BY o.quote_fare,o.offered_at
$$;
REVOKE ALL ON FUNCTION public.rider_driver_quotes(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.rider_driver_quotes(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.driver_negotiation_offers() RETURNS TABLE(id uuid,ride_request_id uuid,expires_at timestamptz,pickup text,destination text,pickup_distance_km numeric,distance_km numeric,duration_min numeric,fare integer,vehicle public.vehicle_kind,negotiated boolean,quote_fare integer,counter_fare integer,negotiation_state text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT o.id,r.id,o.expires_at,r.pickup,r.destination,o.pickup_distance_km,r.distance_km,r.duration_min,CASE WHEN r.negotiated THEN r.proposed_fare ELSE r.fare END,r.vehicle,r.negotiated,o.quote_fare,o.counter_fare,o.negotiation_state FROM public.ride_offers o JOIN public.ride_requests r ON r.id=o.ride_request_id JOIN public.drivers d ON d.user_id=o.driver_id WHERE o.driver_id=auth.uid() AND o.status='pending' AND o.expires_at>now() AND r.created_at>now()-interval '5 minutes' AND r.status IN ('requested','searching','offered') AND d.status='approved' AND d.online AND d.current_mode='driver' ORDER BY o.offered_at
$$;
REVOKE ALL ON FUNCTION public.driver_negotiation_offers() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.driver_negotiation_offers() TO authenticated;
CREATE OR REPLACE FUNCTION public.respond_ride_offer(_offer uuid,_accept boolean) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE o public.ride_offers; r public.ride_requests;
BEGIN
 SELECT * INTO o FROM public.ride_offers WHERE id=_offer AND driver_id=auth.uid();
 IF NOT FOUND THEN RAISE EXCEPTION 'Offer unavailable'; END IF;
 SELECT * INTO r FROM public.ride_requests WHERE id=o.ride_request_id FOR UPDATE;
 IF r.negotiated THEN
  IF _accept THEN
   IF o.negotiation_state='rider_countered' THEN RAISE EXCEPTION 'Review the counter before accepting'; END IF;
   RETURN public.negotiate_ride_offer(_offer,'driver_quote',r.proposed_fare);
  ELSE RETURN public.negotiate_ride_offer(_offer,'decline',NULL); END IF;
 END IF;
 IF _accept THEN RETURN public.assign_quoted_ride_internal(_offer,r.fare); END IF;
 SELECT * INTO o FROM public.ride_offers WHERE id=_offer FOR UPDATE;
 IF o.status<>'pending' OR o.expires_at<=now() OR r.status NOT IN ('requested','searching','offered') THEN RAISE EXCEPTION 'Offer expired'; END IF;
 UPDATE public.ride_offers SET status='declined',responded_at=now() WHERE id=o.id;
 PERFORM public.dispatch_ride_internal(r.id);
 RETURN r.id;
END $$;