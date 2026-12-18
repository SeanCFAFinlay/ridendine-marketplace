-- Multi-service support for RideNDine Drivers (Food Delivery, Parcels & Errands, Passenger Rides)
ALTER TABLE public.drivers
  ADD COLUMN IF NOT EXISTS accepted_service_types text[] NOT NULL
    DEFAULT ARRAY['food_delivery', 'parcel_delivery', 'passenger_ride']::text[];

ALTER TABLE public.deliveries
  ADD COLUMN IF NOT EXISTS job_type text NOT NULL DEFAULT 'food_delivery',
  ADD COLUMN IF NOT EXISTS ride_pin text,
  ADD COLUMN IF NOT EXISTS recipient_name text,
  ADD COLUMN IF NOT EXISTS package_notes text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'deliveries_job_type_check'
  ) THEN
    ALTER TABLE public.deliveries
      ADD CONSTRAINT deliveries_job_type_check
      CHECK (job_type IN ('food_delivery', 'parcel_delivery', 'passenger_ride'));
  END IF;
END $$;
