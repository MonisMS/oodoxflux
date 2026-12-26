// Written by `npm run db:types`. Do not edit. The master copy is db/migrations.
/* eslint-disable @typescript-eslint/no-unused-vars */
import { pgTable, text, timestamp, unique, check, smallint, numeric, integer, type AnyPgColumn, bigint, index, boolean, date, uuid, uniqueIndex, jsonb, primaryKey, pgView, pgEnum } from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"

export const areaUnit = pgEnum("area_unit", ['acre', 'bigha'])
export const billingUnit = pgEnum("billing_unit", ['hour', 'acre', 'day'])
export const bookingStatus = pgEnum("booking_status", ['queued', 'scheduled', 'in_progress', 'completed', 'cancelled'])
export const crop = pgEnum("crop", ['soybean', 'wheat', 'other'])
export const equipmentCondition = pgEnum("equipment_condition", ['new', 'good', 'fair', 'needs_repair'])
export const equipmentStatus = pgEnum("equipment_status", ['pending', 'approved', 'rejected'])
export const expenseCategory = pgEnum("expense_category", ['loan_emi', 'insurance', 'salary', 'repair', 'other'])
export const inspectionStage = pgEnum("inspection_stage", ['out', 'in'])
export const languageCode = pgEnum("language_code", ['hi', 'en'])
export const lineUnit = pgEnum("line_unit", ['hour', 'acre', 'day', 'item'])
export const machineBlockKind = pgEnum("machine_block_kind", ['job', 'service', 'breakdown'])
export const machineStatus = pgEnum("machine_status", ['available', 'under_repair', 'retired'])
export const maintenanceKind = pgEnum("maintenance_kind", ['scheduled_service', 'repair', 'breakdown'])
export const operatorBlockKind = pgEnum("operator_block_kind", ['job', 'leave'])
export const outboxChannel = pgEnum("outbox_channel", ['sms', 'whatsapp'])
export const outboxStatus = pgEnum("outbox_status", ['queued', 'sent', 'failed'])
export const partMovementKind = pgEnum("part_movement_kind", ['purchase', 'used', 'adjustment'])
export const paymentClaimStatus = pgEnum("payment_claim_status", ['pending', 'accepted', 'rejected'])
export const paymentMethod = pgEnum("payment_method", ['cash', 'upi', 'bank_transfer'])
export const replanAnswer = pgEnum("replan_answer", ['waiting', 'accepted', 'another_time'])
export const replanCause = pgEnum("replan_cause", ['rain', 'breakdown', 'leave'])
export const replanResult = pgEnum("replan_result", ['moved', 'queued', 'failed'])
export const requestChannel = pgEnum("request_channel", ['call', 'missed_call', 'whatsapp_voice', 'walk_in', 'group', 'system_followup'])
export const requestStatus = pgEnum("request_status", ['new', 'called_back', 'booked', 'declined'])
export const signupStatus = pgEnum("signup_status", ['pending', 'approved', 'rejected'])
export const subsidyStatus = pgEnum("subsidy_status", ['draft', 'submitted', 'approved', 'received', 'rejected'])
export const toolCheckItem = pgEnum("tool_check_item", ['body', 'blade_nozzle', 'tank_hose', 'accessories', 'clean'])
export const toolCondition = pgEnum("tool_condition", ['good', 'worn', 'damaged', 'lost'])
export const toolKind = pgEnum("tool_kind", ['battery_sprayer', 'water_pump'])
export const userRole = pgEnum("user_role", ['owner', 'staff', 'operator', 'partner', 'farmer'])


export const schemaMigration = pgTable("schema_migration", {
	file: text().primaryKey().notNull(),
	appliedAt: timestamp("applied_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
});

export const district = pgTable("district", {
	id: smallint().primaryKey().generatedAlwaysAsIdentity({ name: "district_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 32767, cache: 1 }),
	name: text().notNull(),
	acresPerBigha: numeric("acres_per_bigha", { precision: 6, scale:  4 }).notNull(),
}, (table) => [
	unique("district_name_key").on(table.name),
	check("district_acres_per_bigha_check", sql`(acres_per_bigha > (0)::numeric) AND (acres_per_bigha < (5)::numeric)`),
]);

export const village = pgTable("village", {
	id: integer().primaryKey().generatedAlwaysAsIdentity({ name: "village_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 2147483647, cache: 1 }),
	districtId: smallint("district_id").notNull(),
	name: text().notNull(),
	nameHi: text("name_hi"),
	latitude: numeric({ precision: 9, scale:  6 }).notNull(),
	longitude: numeric({ precision: 9, scale:  6 }).notNull(),
}, (table) => [
	unique("village_district_id_name_key").on(table.districtId, table.name),
	check("village_latitude_check", sql`(latitude >= ('-90'::integer)::numeric) AND (latitude <= (90)::numeric)`),
	check("village_longitude_check", sql`(longitude >= ('-180'::integer)::numeric) AND (longitude <= (180)::numeric)`),
]);

export const farmerGroup = pgTable("farmer_group", {
	id: integer().primaryKey().generatedAlwaysAsIdentity({ name: "farmer_group_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 2147483647, cache: 1 }),
	name: text().notNull(),
	villageId: integer("village_id").notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	leaderFarmerId: bigint("leader_farmer_id", { mode: "number" }),
}, (table) => [
	unique("farmer_group_village_id_name_key").on(table.name, table.villageId),
]);

export const farmer = pgTable("farmer", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "farmer_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	fullName: text("full_name").notNull(),
	phone: text().notNull(),
	villageId: integer("village_id").notNull(),
	farmerGroupId: integer("farmer_group_id"),
	preferredLanguage: languageCode("preferred_language").default('hi').notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	linkVersion: integer("link_version").default(1).notNull(),
}, (table) => [
	index("farmer_name_trgm_idx").using("gin", table.fullName.asc().nullsLast().op("gin_trgm_ops")),
	index("farmer_village_idx").using("btree", table.villageId.asc().nullsLast().op("int4_ops")),
	unique("farmer_phone_key").on(table.phone),
	check("farmer_full_name_check", sql`length(TRIM(BOTH FROM full_name)) > 0`),
	check("farmer_link_version_check", sql`link_version > 0`),
	check("farmer_phone_check", sql`phone ~ '^[6-9][0-9]{9}$'::text`),
]);

export const field = pgTable("field", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "field_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	farmerId: bigint("farmer_id", { mode: "number" }).notNull(),
	villageId: integer("village_id").notNull(),
	label: text().notNull(),
	areaAcres: numeric("area_acres", { precision: 7, scale:  2 }).notNull(),
	enteredArea: numeric("entered_area", { precision: 8, scale:  2 }).notNull(),
	enteredUnit: areaUnit("entered_unit").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("field_farmer_idx").using("btree", table.farmerId.asc().nullsLast().op("int8_ops")),
	unique("field_farmer_id_label_key").on(table.farmerId, table.label),
	unique("field_id_farmer_key").on(table.farmerId, table.id),
	check("field_area_acres_check", sql`(area_acres > (0)::numeric) AND (area_acres <= (500)::numeric)`),
	check("field_entered_area_check", sql`entered_area > (0)::numeric`),
	check("field_label_check", sql`length(TRIM(BOTH FROM label)) > 0`),
]);

export const machineType = pgTable("machine_type", {
	id: smallint().primaryKey().generatedAlwaysAsIdentity({ name: "machine_type_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 32767, cache: 1 }),
	code: text().notNull(),
	name: text().notNull(),
	hasEngine: boolean("has_engine").notNull(),
	serviceIntervalHours: integer("service_interval_hours"),
}, (table) => [
	unique("machine_type_code_key").on(table.code),
	check("engine_needs_interval", sql`has_engine = (service_interval_hours IS NOT NULL)`),
	check("machine_type_service_interval_hours_check", sql`service_interval_hours > 0`),
]);

export const rateCard = pgTable("rate_card", {
	id: integer().primaryKey().generatedAlwaysAsIdentity({ name: "rate_card_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 2147483647, cache: 1 }),
	rentalServiceId: smallint("rental_service_id").notNull(),
	farmerGroupId: integer("farmer_group_id"),
	rate: numeric({ precision: 10, scale:  2 }).notNull(),
	validFrom: date("valid_from").notNull(),
	validTo: date("valid_to"),
}, (table) => [
	check("rate_card_check", sql`(valid_to IS NULL) OR (valid_to >= valid_from)`),
	check("rate_card_rate_check", sql`rate > (0)::numeric`),
]);

export const tool = pgTable("tool", {
	id: integer().primaryKey().generatedAlwaysAsIdentity({ name: "tool_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 2147483647, cache: 1 }),
	code: text().notNull(),
	kind: toolKind().notNull(),
	rentalServiceId: smallint("rental_service_id").notNull(),
	condition: toolCondition().default('good').notNull(),
	isActive: boolean("is_active").default(true).notNull(),
}, (table) => [
	unique("tool_code_key").on(table.code),
]);

export const rentalService = pgTable("rental_service", {
	id: smallint().primaryKey().generatedAlwaysAsIdentity({ name: "rental_service_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 32767, cache: 1 }),
	code: text().notNull(),
	name: text().notNull(),
	nameHi: text("name_hi").notNull(),
	billingUnit: billingUnit("billing_unit").notNull(),
	needsOperator: boolean("needs_operator").notNull(),
	isTakeHome: boolean("is_take_home").default(false).notNull(),
	depositAmount: numeric("deposit_amount", { precision: 10, scale:  2 }).default('0').notNull(),
	engineHoursPerAcre: numeric("engine_hours_per_acre", { precision: 4, scale:  2 }),
	minimumCharge: numeric("minimum_charge", { precision: 10, scale:  2 }).default('0').notNull(),
}, (table) => [
	unique("rental_service_code_key").on(table.code),
	check("hours_per_acre_only_for_acre_billing", sql`(engine_hours_per_acre IS NULL) OR (billing_unit = 'acre'::billing_unit)`),
	check("rental_service_deposit_amount_check", sql`deposit_amount >= (0)::numeric`),
	check("rental_service_engine_hours_per_acre_check", sql`engine_hours_per_acre > (0)::numeric`),
	check("rental_service_minimum_charge_check", sql`minimum_charge >= (0)::numeric`),
	check("take_home_has_no_operator", sql`NOT (is_take_home AND needs_operator)`),
]);

export const machine = pgTable("machine", {
	id: integer().primaryKey().generatedAlwaysAsIdentity({ name: "machine_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 2147483647, cache: 1 }),
	code: text().notNull(),
	machineTypeId: smallint("machine_type_id").notNull(),
	makeModel: text("make_model"),
	purchasedOn: date("purchased_on"),
	purchaseCost: numeric("purchase_cost", { precision: 12, scale:  2 }),
	engineHours: numeric("engine_hours", { precision: 9, scale:  1 }).default('0').notNull(),
	lastServiceEngineHours: numeric("last_service_engine_hours", { precision: 9, scale:  1 }).default('0').notNull(),
	status: machineStatus().default('available').notNull(),
	serviceIntervalHours: integer("service_interval_hours"),
	partnerEquipmentId: integer("partner_equipment_id"),
}, (table) => [
	index("machine_partner_equipment_idx").using("btree", table.partnerEquipmentId.asc().nullsLast().op("int4_ops")).where(sql`(partner_equipment_id IS NOT NULL)`),
	unique("machine_code_key").on(table.code),
	check("machine_check", sql`last_service_engine_hours <= engine_hours`),
	check("machine_engine_hours_check", sql`engine_hours >= (0)::numeric`),
	check("machine_last_service_engine_hours_check", sql`last_service_engine_hours >= (0)::numeric`),
	check("machine_purchase_cost_check", sql`purchase_cost >= (0)::numeric`),
	check("machine_service_interval_hours_check", sql`service_interval_hours > 0`),
]);

export const bookingRequest = pgTable("booking_request", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "booking_request_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	channel: requestChannel().notNull(),
	callerPhone: text("caller_phone").notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	farmerId: bigint("farmer_id", { mode: "number" }),
	farmerGroupId: integer("farmer_group_id"),
	rentalServiceId: smallint("rental_service_id"),
	note: text(),
	voiceNotePath: text("voice_note_path"),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	parentBookingId: bigint("parent_booking_id", { mode: "number" }),
	receivedAt: timestamp("received_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	status: requestStatus().default('new').notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	handledBy: bigint("handled_by", { mode: "number" }),
	handledAt: timestamp("handled_at", { withTimezone: true, mode: 'string' }),
}, (table) => [
	index("booking_request_open_idx").using("btree", table.receivedAt.asc().nullsLast().op("timestamptz_ops")).where(sql`(status = 'new'::request_status)`),
	check("booking_request_caller_phone_check", sql`caller_phone ~ '^[6-9][0-9]{9}$'::text`),
	check("followup_has_parent", sql`(channel = 'system_followup'::request_channel) = (parent_booking_id IS NOT NULL)`),
	check("handled_request_has_handler", sql`(status = 'new'::request_status) OR ((handled_by IS NOT NULL) AND (handled_at IS NOT NULL))`),
]);

export const machineSchedule = pgTable("machine_schedule", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "machine_schedule_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	machineId: integer("machine_id").notNull(),
	kind: machineBlockKind().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	bookingId: bigint("booking_id", { mode: "number" }),
	startsAt: timestamp("starts_at", { withTimezone: true, mode: 'string' }).notNull(),
	endsAt: timestamp("ends_at", { withTimezone: true, mode: 'string' }).notNull(),
	travelMinutes: smallint("travel_minutes").default(0).notNull(),
	isCancelled: boolean("is_cancelled").default(false).notNull(),
	note: text(),
}, (table) => [
	index("machine_schedule_booking_idx").using("btree", table.bookingId.asc().nullsLast().op("int8_ops")),
	check("job_has_booking", sql`(kind = 'job'::machine_block_kind) = (booking_id IS NOT NULL)`),
	check("machine_schedule_check", sql`ends_at > starts_at`),
	check("machine_schedule_travel_minutes_check", sql`(travel_minutes >= 0) AND (travel_minutes <= 600)`),
	check("travel_fits_in_block", sql`(ends_at - starts_at) > make_interval(mins => (travel_minutes)::integer)`),
]);

export const appUser = pgTable("app_user", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "app_user_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	fullName: text("full_name").notNull(),
	phone: text().notNull(),
	role: userRole().notNull(),
	passwordHash: text("password_hash").notNull(),
	hourlyWage: numeric("hourly_wage", { precision: 8, scale:  2 }),
	isActive: boolean("is_active").default(true).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	sessionVersion: integer("session_version").default(1).notNull(),
}, (table) => [
	unique("app_user_id_role_key").on(table.id, table.role),
	unique("app_user_phone_key").on(table.phone),
	check("app_user_full_name_check", sql`length(TRIM(BOTH FROM full_name)) > 0`),
	check("app_user_hourly_wage_check", sql`hourly_wage >= (0)::numeric`),
	check("app_user_phone_check", sql`phone ~ '^[6-9][0-9]{9}$'::text`),
	check("app_user_session_version_check", sql`session_version > 0`),
	check("operator_has_wage", sql`(role <> 'operator'::user_role) OR (hourly_wage IS NOT NULL)`),
]);

export const season = pgTable("season", {
	id: smallint().primaryKey().generatedAlwaysAsIdentity({ name: "season_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 32767, cache: 1 }),
	name: text().notNull(),
	startsOn: date("starts_on").notNull(),
	endsOn: date("ends_on").notNull(),
}, (table) => [
	unique("season_name_key").on(table.name),
	check("season_check", sql`ends_on > starts_on`),
]);

export const fuelLog = pgTable("fuel_log", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "fuel_log_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	machineId: integer("machine_id").notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	jobCardId: bigint("job_card_id", { mode: "number" }),
	litres: numeric({ precision: 6, scale:  1 }).notNull(),
	amount: numeric({ precision: 10, scale:  2 }).notNull(),
	engineHoursAtFill: numeric("engine_hours_at_fill", { precision: 9, scale:  1 }).notNull(),
	filledAt: timestamp("filled_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	filledBy: bigint("filled_by", { mode: "number" }).notNull(),
}, (table) => [
	index("fuel_log_machine_idx").using("btree", table.machineId.asc().nullsLast().op("int4_ops"), table.filledAt.asc().nullsLast().op("int4_ops")),
	check("fuel_log_amount_check", sql`amount > (0)::numeric`),
	check("fuel_log_engine_hours_at_fill_check", sql`engine_hours_at_fill >= (0)::numeric`),
	check("fuel_log_litres_check", sql`(litres > (0)::numeric) AND (litres <= (500)::numeric)`),
]);

export const operatorSchedule = pgTable("operator_schedule", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "operator_schedule_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	operatorId: bigint("operator_id", { mode: "number" }).notNull(),
	operatorRole: userRole("operator_role").default('operator').notNull(),
	kind: operatorBlockKind().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	bookingId: bigint("booking_id", { mode: "number" }),
	startsAt: timestamp("starts_at", { withTimezone: true, mode: 'string' }).notNull(),
	endsAt: timestamp("ends_at", { withTimezone: true, mode: 'string' }).notNull(),
	isCancelled: boolean("is_cancelled").default(false).notNull(),
	note: text(),
}, (table) => [
	index("operator_schedule_booking_idx").using("btree", table.bookingId.asc().nullsLast().op("int8_ops")),
	check("job_has_booking", sql`(kind = 'job'::operator_block_kind) = (booking_id IS NOT NULL)`),
	check("operator_schedule_check", sql`ends_at > starts_at`),
	check("operator_schedule_operator_role_check", sql`operator_role = 'operator'::user_role`),
]);

export const jobCard = pgTable("job_card", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "job_card_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	bookingId: bigint("booking_id", { mode: "number" }).notNull(),
	machineId: integer("machine_id").notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	operatorId: bigint("operator_id", { mode: "number" }).notNull(),
	operatorRole: userRole("operator_role").default('operator').notNull(),
	startedAt: timestamp("started_at", { withTimezone: true, mode: 'string' }).notNull(),
	endedAt: timestamp("ended_at", { withTimezone: true, mode: 'string' }),
	hourMeterStart: numeric("hour_meter_start", { precision: 9, scale:  1 }).notNull(),
	hourMeterEnd: numeric("hour_meter_end", { precision: 9, scale:  1 }),
	downtimeMinutes: smallint("downtime_minutes").default(0).notNull(),
	downtimeReason: text("downtime_reason"),
	areaCoveredAcres: numeric("area_covered_acres", { precision: 7, scale:  2 }),
	finishedFieldPhotoPath: text("finished_field_photo_path"),
	farmerConfirmedAt: timestamp("farmer_confirmed_at", { withTimezone: true, mode: 'string' }),
	farmerDisputeNote: text("farmer_dispute_note"),
	countedEngineHours: numeric("counted_engine_hours", { precision: 9, scale:  1 }).default('0').notNull(),
	payoutId: bigint("payout_id", { mode: "number" }),
	farmerDisputedAt: timestamp("farmer_disputed_at", { withTimezone: true, mode: 'string' }),
	clientUuid: uuid("client_uuid"),
	stuckEngineOn: boolean("stuck_engine_on").default(true).notNull(),
	farmerConfirmMethod: text("farmer_confirm_method"),
	farmerSignaturePath: text("farmer_signature_path"),
}, (table) => [
	index("job_card_open_dispute_idx").using("btree", table.farmerDisputedAt.asc().nullsLast().op("timestamptz_ops")).where(sql`((farmer_disputed_at IS NOT NULL) AND (farmer_confirmed_at IS NULL))`),
	index("job_card_operator_idx").using("btree", table.operatorId.asc().nullsLast().op("int8_ops"), table.startedAt.asc().nullsLast().op("int8_ops")),
	unique("job_card_booking_id_key").on(table.bookingId),
	unique("job_card_client_uuid_key").on(table.clientUuid),
	check("confirm_after_dispute", sql`(farmer_disputed_at IS NULL) OR (farmer_confirmed_at IS NULL) OR (farmer_confirmed_at > farmer_disputed_at)`),
	check("confirm_needs_evidence", sql`(farmer_confirmed_at IS NULL) OR ((ended_at IS NOT NULL) AND (hour_meter_end IS NOT NULL) AND (finished_field_photo_path IS NOT NULL))`),
	check("dispute_after_job_finished", sql`(farmer_disputed_at IS NULL) OR ((ended_at IS NOT NULL) AND (farmer_disputed_at >= ended_at))`),
	check("dispute_is_explained", sql`((farmer_disputed_at IS NULL) AND (farmer_dispute_note IS NULL)) OR ((farmer_disputed_at IS NOT NULL) AND (farmer_dispute_note IS NOT NULL) AND (length(TRIM(BOTH FROM farmer_dispute_note)) > 0))`),
	check("downtime_is_explained", sql`(downtime_minutes = 0) OR ((downtime_reason IS NOT NULL) AND (length(TRIM(BOTH FROM downtime_reason)) > 0))`),
	check("downtime_within_meter", sql`(hour_meter_end IS NULL) OR (NOT stuck_engine_on) OR ((downtime_minutes)::numeric <= ((hour_meter_end - hour_meter_start) * (60)::numeric))`),
	check("job_card_area_covered_acres_check", sql`area_covered_acres > (0)::numeric`),
	check("job_card_check", sql`(ended_at IS NULL) OR (ended_at > started_at)`),
	check("job_card_check1", sql`(hour_meter_end IS NULL) OR (hour_meter_end >= hour_meter_start)`),
	check("job_card_counted_engine_hours_check", sql`counted_engine_hours >= (0)::numeric`),
	check("job_card_downtime_minutes_check", sql`downtime_minutes >= 0`),
	check("job_card_hour_meter_start_check", sql`hour_meter_start >= (0)::numeric`),
	check("job_card_operator_role_check", sql`operator_role = 'operator'::user_role`),
]);

export const booking = pgTable("booking", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "booking_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	bookingRequestId: bigint("booking_request_id", { mode: "number" }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	farmerId: bigint("farmer_id", { mode: "number" }).notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	fieldId: bigint("field_id", { mode: "number" }),
	rentalServiceId: smallint("rental_service_id").notNull(),
	seasonId: smallint("season_id").notNull(),
	crop: crop(),
	preferredDate: date("preferred_date").notNull(),
	queuedAt: timestamp("queued_at", { withTimezone: true, mode: 'string' }).notNull(),
	queuePriority: smallint("queue_priority").default(0).notNull(),
	queueOverrideReason: text("queue_override_reason"),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	queueOverrideBy: bigint("queue_override_by", { mode: "number" }),
	quotedRate: numeric("quoted_rate", { precision: 10, scale:  2 }).notNull(),
	estimatedQuantity: numeric("estimated_quantity", { precision: 8, scale:  2 }).notNull(),
	status: bookingStatus().default('queued').notNull(),
	cancelReason: text("cancel_reason"),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	createdBy: bigint("created_by", { mode: "number" }).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	minimumCharge: numeric("minimum_charge", { precision: 10, scale:  2 }).default('0').notNull(),
	bookedByName: text("booked_by_name"),
	bookedByPhone: text("booked_by_phone"),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	continuesBookingId: bigint("continues_booking_id", { mode: "number" }),
	toolKind: toolKind("tool_kind"),
}, (table) => [
	index("booking_farmer_idx").using("btree", table.farmerId.asc().nullsLast().op("int8_ops")),
	index("booking_queue_idx").using("btree", table.rentalServiceId.asc().nullsLast().op("timestamptz_ops"), table.queuePriority.desc().nullsFirst().op("int2_ops"), table.queuedAt.asc().nullsLast().op("int2_ops")).where(sql`(status = 'queued'::booking_status)`),
	unique("booking_continues_booking_id_key").on(table.continuesBookingId),
	check("booked_by_is_named", sql`((booked_by_name IS NULL) AND (booked_by_phone IS NULL)) OR ((booked_by_name IS NOT NULL) AND (length(TRIM(BOTH FROM booked_by_name)) > 0))`),
	check("booking_booked_by_phone_check", sql`booked_by_phone ~ '^[6-9][0-9]{9}$'::text`),
	check("booking_does_not_continue_itself", sql`continues_booking_id <> id`),
	check("booking_estimated_quantity_check", sql`estimated_quantity > (0)::numeric`),
	check("booking_minimum_charge_check", sql`minimum_charge >= (0)::numeric`),
	check("booking_queue_priority_check", sql`(queue_priority >= 0) AND (queue_priority <= 9)`),
	check("booking_quoted_rate_check", sql`quoted_rate > (0)::numeric`),
	check("cancel_is_explained", sql`(status <> 'cancelled'::booking_status) OR ((cancel_reason IS NOT NULL) AND (length(TRIM(BOTH FROM cancel_reason)) > 0))`),
	check("override_is_explained", sql`((queue_priority = 0) AND (queue_override_reason IS NULL) AND (queue_override_by IS NULL)) OR ((queue_priority > 0) AND (queue_override_reason IS NOT NULL) AND (length(TRIM(BOTH FROM queue_override_reason)) > 0) AND (queue_override_by IS NOT NULL))`),
]);

export const maintenanceEvent = pgTable("maintenance_event", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "maintenance_event_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	machineId: integer("machine_id").notNull(),
	kind: maintenanceKind().notNull(),
	reportedAt: timestamp("reported_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	reportedBy: bigint("reported_by", { mode: "number" }).notNull(),
	engineHours: numeric("engine_hours", { precision: 9, scale:  1 }).notNull(),
	description: text().notNull(),
	resolvedAt: timestamp("resolved_at", { withTimezone: true, mode: 'string' }),
	labourCost: numeric("labour_cost", { precision: 10, scale:  2 }).default('0').notNull(),
	mechanicContact: text("mechanic_contact"),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	jobCardId: bigint("job_card_id", { mode: "number" }),
}, (table) => [
	index("maintenance_event_machine_idx").using("btree", table.machineId.asc().nullsLast().op("int4_ops"), table.reportedAt.asc().nullsLast().op("int4_ops")),
	check("maintenance_event_check", sql`(resolved_at IS NULL) OR (resolved_at >= reported_at)`),
	check("maintenance_event_description_check", sql`length(TRIM(BOTH FROM description)) > 0`),
	check("maintenance_event_engine_hours_check", sql`engine_hours >= (0)::numeric`),
	check("maintenance_event_labour_cost_check", sql`labour_cost >= (0)::numeric`),
]);

export const toolCheckout = pgTable("tool_checkout", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "tool_checkout_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	toolId: integer("tool_id").notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	farmerId: bigint("farmer_id", { mode: "number" }).notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	bookingId: bigint("booking_id", { mode: "number" }),
	checkedOutAt: timestamp("checked_out_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	dueBackAt: timestamp("due_back_at", { withTimezone: true, mode: 'string' }).notNull(),
	dailyRate: numeric("daily_rate", { precision: 8, scale:  2 }).notNull(),
	depositAmount: numeric("deposit_amount", { precision: 8, scale:  2 }).notNull(),
	conditionOut: toolCondition("condition_out").notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	checkedOutBy: bigint("checked_out_by", { mode: "number" }).notNull(),
	returnedAt: timestamp("returned_at", { withTimezone: true, mode: 'string' }),
	conditionIn: toolCondition("condition_in"),
	damageNote: text("damage_note"),
	damageCharge: numeric("damage_charge", { precision: 8, scale:  2 }).default('0').notNull(),
	depositRefunded: numeric("deposit_refunded", { precision: 8, scale:  2 }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	checkedInBy: bigint("checked_in_by", { mode: "number" }),
	depositMethod: paymentMethod("deposit_method"),
	depositReference: text("deposit_reference"),
	refundMethod: paymentMethod("refund_method"),
	refundReference: text("refund_reference"),
	lastContactAt: timestamp("last_contact_at", { withTimezone: true, mode: 'string' }),
	lastContactNote: text("last_contact_note"),
}, (table) => [
	index("tool_checkout_farmer_idx").using("btree", table.farmerId.asc().nullsLast().op("int8_ops")),
	uniqueIndex("tool_checkout_one_open_per_tool").using("btree", table.toolId.asc().nullsLast().op("int4_ops")).where(sql`(returned_at IS NULL)`),
	index("tool_checkout_open_idx").using("btree", table.dueBackAt.asc().nullsLast().op("timestamptz_ops")).where(sql`(returned_at IS NULL)`),
	check("damage_is_explained", sql`(damage_charge = (0)::numeric) OR ((damage_note IS NOT NULL) AND (length(TRIM(BOTH FROM damage_note)) > 0))`),
	check("deposit_is_paid", sql`(deposit_amount > (0)::numeric) = (deposit_method IS NOT NULL)`),
	check("deposit_upi_has_reference", sql`(deposit_method IS DISTINCT FROM 'upi'::payment_method) OR ((deposit_reference IS NOT NULL) AND (length(TRIM(BOTH FROM deposit_reference)) > 0))`),
	check("refund_is_handed_back", sql`(COALESCE(deposit_refunded, (0)::numeric) > (0)::numeric) = (refund_method IS NOT NULL)`),
	check("refund_upi_has_reference", sql`(refund_method IS DISTINCT FROM 'upi'::payment_method) OR ((refund_reference IS NOT NULL) AND (length(TRIM(BOTH FROM refund_reference)) > 0))`),
	check("refund_within_deposit", sql`(deposit_refunded IS NULL) OR ((deposit_refunded >= (0)::numeric) AND (deposit_refunded <= deposit_amount))`),
	check("return_is_complete", sql`((returned_at IS NULL) AND (condition_in IS NULL) AND (checked_in_by IS NULL) AND (deposit_refunded IS NULL)) OR ((returned_at IS NOT NULL) AND (condition_in IS NOT NULL) AND (checked_in_by IS NOT NULL) AND (deposit_refunded IS NOT NULL))`),
	check("tool_checkout_check", sql`due_back_at > checked_out_at`),
	check("tool_checkout_check1", sql`(returned_at IS NULL) OR (returned_at >= checked_out_at)`),
	check("tool_checkout_condition_out_check", sql`condition_out = ANY (ARRAY['good'::tool_condition, 'worn'::tool_condition])`),
	check("tool_checkout_daily_rate_check", sql`daily_rate > (0)::numeric`),
	check("tool_checkout_damage_charge_check", sql`damage_charge >= (0)::numeric`),
	check("tool_checkout_deposit_amount_check", sql`deposit_amount >= (0)::numeric`),
]);

export const sparePart = pgTable("spare_part", {
	id: integer().primaryKey().generatedAlwaysAsIdentity({ name: "spare_part_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 2147483647, cache: 1 }),
	partNo: text("part_no").notNull(),
	name: text().notNull(),
	machineTypeId: smallint("machine_type_id").notNull(),
	reorderLevel: integer("reorder_level").default(1).notNull(),
	unitCost: numeric("unit_cost", { precision: 10, scale:  2 }).notNull(),
}, (table) => [
	unique("spare_part_part_no_key").on(table.partNo),
	check("spare_part_reorder_level_check", sql`reorder_level >= 0`),
	check("spare_part_unit_cost_check", sql`unit_cost >= (0)::numeric`),
]);

export const invoice = pgTable("invoice", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "invoice_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	invoiceNo: text("invoice_no").notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	farmerId: bigint("farmer_id", { mode: "number" }).notNull(),
	issuedOn: date("issued_on").default(sql`CURRENT_DATE`).notNull(),
	dueOn: date("due_on").notNull(),
	taxNote: text("tax_note").default('Hire of agricultural machinery: no GST charged').notNull(),
	isVoid: boolean("is_void").default(false).notNull(),
	voidReason: text("void_reason"),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	createdBy: bigint("created_by", { mode: "number" }).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("invoice_farmer_idx").using("btree", table.farmerId.asc().nullsLast().op("int8_ops")),
	unique("invoice_invoice_no_key").on(table.invoiceNo),
	check("invoice_check", sql`due_on >= issued_on`),
	check("void_is_explained", sql`(NOT is_void) OR ((void_reason IS NOT NULL) AND (length(TRIM(BOTH FROM void_reason)) > 0))`),
]);

export const sparePartMovement = pgTable("spare_part_movement", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "spare_part_movement_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	sparePartId: integer("spare_part_id").notNull(),
	kind: partMovementKind().notNull(),
	quantity: integer().notNull(),
	unitCost: numeric("unit_cost", { precision: 10, scale:  2 }).notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	maintenanceEventId: bigint("maintenance_event_id", { mode: "number" }),
	movedAt: timestamp("moved_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	movedBy: bigint("moved_by", { mode: "number" }).notNull(),
}, (table) => [
	index("spare_part_movement_part_idx").using("btree", table.sparePartId.asc().nullsLast().op("int4_ops")),
	check("purchase_adds_stock", sql`(kind <> 'purchase'::part_movement_kind) OR (quantity > 0)`),
	check("spare_part_movement_quantity_check", sql`quantity <> 0`),
	check("spare_part_movement_unit_cost_check", sql`unit_cost >= (0)::numeric`),
	check("use_names_the_repair", sql`(kind <> 'used'::part_movement_kind) OR ((quantity < 0) AND (maintenance_event_id IS NOT NULL))`),
]);

export const invoiceLine = pgTable("invoice_line", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "invoice_line_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	invoiceId: bigint("invoice_id", { mode: "number" }).notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	jobCardId: bigint("job_card_id", { mode: "number" }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	toolCheckoutId: bigint("tool_checkout_id", { mode: "number" }),
	description: text().notNull(),
	quantity: numeric({ precision: 8, scale:  2 }).notNull(),
	unit: lineUnit().notNull(),
	rate: numeric({ precision: 10, scale:  2 }).notNull(),
	amount: numeric({ precision: 12, scale:  2 }).generatedAlwaysAs(sql`round((quantity * rate), 2)`),
}, (table) => [
	index("invoice_line_invoice_idx").using("btree", table.invoiceId.asc().nullsLast().op("int8_ops")),
	index("invoice_line_job_card_idx").using("btree", table.jobCardId.asc().nullsLast().op("int8_ops")),
	check("invoice_line_quantity_check", sql`quantity > (0)::numeric`),
	check("invoice_line_rate_check", sql`rate >= (0)::numeric`),
	check("one_source_per_line", sql`num_nonnulls(job_card_id, tool_checkout_id) <= 1`),
]);

export const machineLoan = pgTable("machine_loan", {
	id: integer().primaryKey().generatedAlwaysAsIdentity({ name: "machine_loan_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 2147483647, cache: 1 }),
	machineId: integer("machine_id").notNull(),
	lender: text().notNull(),
	principal: numeric({ precision: 12, scale:  2 }).notNull(),
	emiAmount: numeric("emi_amount", { precision: 10, scale:  2 }).notNull(),
	emiDay: smallint("emi_day").notNull(),
	startsOn: date("starts_on").notNull(),
	endsOn: date("ends_on").notNull(),
	firstTrackedDueOn: date("first_tracked_due_on").notNull(),
}, (table) => [
	check("machine_loan_check", sql`ends_on > starts_on`),
	check("machine_loan_emi_amount_check", sql`emi_amount > (0)::numeric`),
	check("machine_loan_emi_day_check", sql`(emi_day >= 1) AND (emi_day <= 28)`),
	check("machine_loan_principal_check", sql`principal > (0)::numeric`),
]);

export const operatorPayout = pgTable("operator_payout", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "operator_payout_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	operatorId: bigint("operator_id", { mode: "number" }).notNull(),
	operatorRole: userRole("operator_role").default('operator').notNull(),
	periodStart: date("period_start").notNull(),
	periodEnd: date("period_end").notNull(),
	hours: numeric({ precision: 7, scale:  1 }).notNull(),
	amount: numeric({ precision: 10, scale:  2 }).notNull(),
	paidAt: timestamp("paid_at", { withTimezone: true, mode: 'string' }),
}, (table) => [
	check("operator_payout_amount_check", sql`amount >= (0)::numeric`),
	check("operator_payout_check", sql`period_end >= period_start`),
	check("operator_payout_hours_check", sql`hours >= (0)::numeric`),
	check("operator_payout_operator_role_check", sql`operator_role = 'operator'::user_role`),
]);

export const payment = pgTable("payment", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "payment_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	farmerId: bigint("farmer_id", { mode: "number" }).notNull(),
	amount: numeric({ precision: 12, scale:  2 }).notNull(),
	method: paymentMethod().notNull(),
	reference: text(),
	receivedAt: timestamp("received_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	receivedBy: bigint("received_by", { mode: "number" }).notNull(),
	cancelledAt: timestamp("cancelled_at", { withTimezone: true, mode: 'string' }),
	cancelledBy: bigint("cancelled_by", { mode: "number" }),
	cancelReason: text("cancel_reason"),
}, (table) => [
	index("payment_farmer_idx").using("btree", table.farmerId.asc().nullsLast().op("int8_ops")),
	uniqueIndex("payment_upi_reference_key").using("btree", sql`upper(regexp_replace(reference, '\s'::text, ''::text, 'g'::text`).where(sql`(method = 'upi'::payment_method)`),
	check("payment_amount_check", sql`amount > (0)::numeric`),
	check("upi_has_reference", sql`(method <> 'upi'::payment_method) OR ((reference IS NOT NULL) AND (length(TRIM(BOTH FROM reference)) > 0))`),
]);

export const expense = pgTable("expense", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "expense_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	machineId: integer("machine_id"),
	machineLoanId: integer("machine_loan_id"),
	category: expenseCategory().notNull(),
	amount: numeric({ precision: 12, scale:  2 }).notNull(),
	spentOn: date("spent_on").notNull(),
	note: text(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	recordedBy: bigint("recorded_by", { mode: "number" }).notNull(),
	emiDueOn: date("emi_due_on"),
}, (table) => [
	index("expense_machine_idx").using("btree", table.machineId.asc().nullsLast().op("int4_ops"), table.spentOn.asc().nullsLast().op("int4_ops")),
	check("emi_names_the_loan", sql`(category <> 'loan_emi'::expense_category) OR (machine_loan_id IS NOT NULL)`),
	check("expense_amount_check", sql`amount > (0)::numeric`),
]);

export const subsidyClaim = pgTable("subsidy_claim", {
	id: integer().primaryKey().generatedAlwaysAsIdentity({ name: "subsidy_claim_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 2147483647, cache: 1 }),
	machineId: integer("machine_id").notNull(),
	schemeName: text("scheme_name").notNull(),
	subsidyPercent: numeric("subsidy_percent", { precision: 5, scale:  2 }).notNull(),
	eligibleCost: numeric("eligible_cost", { precision: 12, scale:  2 }).notNull(),
	claimAmount: numeric("claim_amount", { precision: 12, scale:  2 }).generatedAlwaysAs(sql`round(((eligible_cost * subsidy_percent) / (100)::numeric), 2)`),
	status: subsidyStatus().default('draft').notNull(),
	submittedOn: date("submitted_on"),
	approvedOn: date("approved_on"),
	receivedAmount: numeric("received_amount", { precision: 12, scale:  2 }),
	receivedOn: date("received_on"),
	rejectedOn: date("rejected_on"),
	rejectionReason: text("rejection_reason"),
}, (table) => [
	check("received_has_amount", sql`(status <> 'received'::subsidy_status) OR ((received_amount IS NOT NULL) AND (received_on IS NOT NULL))`),
	check("submitted_has_date", sql`(status = ANY (ARRAY['draft'::subsidy_status, 'rejected'::subsidy_status])) OR (submitted_on IS NOT NULL)`),
	check("subsidy_claim_eligible_cost_check", sql`eligible_cost > (0)::numeric`),
	check("subsidy_claim_received_amount_check", sql`received_amount >= (0)::numeric`),
	check("subsidy_claim_subsidy_percent_check", sql`(subsidy_percent > (0)::numeric) AND (subsidy_percent <= (100)::numeric)`),
]);

export const notificationOutbox = pgTable("notification_outbox", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "notification_outbox_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	channel: outboxChannel().default('sms').notNull(),
	toPhone: text("to_phone").notNull(),
	templateCode: text("template_code").notNull(),
	language: languageCode().notNull(),
	body: text().notNull(),
	dedupeKey: text("dedupe_key"),
	status: outboxStatus().default('queued').notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	sentAt: timestamp("sent_at", { withTimezone: true, mode: 'string' }),
}, (table) => [
	index("outbox_queued_idx").using("btree", table.createdAt.asc().nullsLast().op("timestamptz_ops")).where(sql`(status = 'queued'::outbox_status)`),
	unique("notification_outbox_dedupe_key_key").on(table.dedupeKey),
	check("notification_outbox_to_phone_check", sql`to_phone ~ '^[6-9][0-9]{9}$'::text`),
	check("sent_has_time", sql`(status = 'sent'::outbox_status) = (sent_at IS NOT NULL)`),
]);

export const auditLog = pgTable("audit_log", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "audit_log_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	actorId: bigint("actor_id", { mode: "number" }),
	action: text().notNull(),
	entity: text().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	entityId: bigint("entity_id", { mode: "number" }),
	details: jsonb(),
	at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
]);

export const reportShare = pgTable("report_share", {
	token: uuid().defaultRandom().primaryKey().notNull(),
	report: text().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	createdBy: bigint("created_by", { mode: "number" }).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'string' }).notNull(),
}, (table) => [
	check("report_share_check", sql`expires_at > created_at`),
	check("report_share_report_check", sql`report = ANY (ARRAY['owner_summary'::text, 'dues_by_village'::text, 'machine_profit'::text])`),
]);

export const partner = pgTable("partner", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	userId: bigint("user_id", { mode: "number" }).primaryKey().notNull(),
	userRole: userRole("user_role").default('partner').notNull(),
	villageId: integer("village_id"),
	upiId: text("upi_id"),
}, (table) => [
	check("partner_upi_id_check", sql`upi_id ~ '^[A-Za-z0-9._-]{2,64}@[A-Za-z]{2,64}$'::text`),
	check("partner_user_role_check", sql`user_role = 'partner'::user_role`),
]);

export const fieldCash = pgTable("field_cash", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "field_cash_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	jobCardId: bigint("job_card_id", { mode: "number" }).notNull(),
	amount: numeric({ precision: 12, scale:  2 }).notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	collectedBy: bigint("collected_by", { mode: "number" }).notNull(),
	collectedAt: timestamp("collected_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	handedOverAt: timestamp("handed_over_at", { withTimezone: true, mode: 'string' }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	handedOverTo: bigint("handed_over_to", { mode: "number" }),
}, (table) => [
	index("field_cash_job_card_idx").using("btree", table.jobCardId.asc().nullsLast().op("int8_ops")),
	index("field_cash_open_idx").using("btree", table.collectedAt.asc().nullsLast().op("timestamptz_ops")).where(sql`(handed_over_at IS NULL)`),
	check("field_cash_amount_check", sql`amount > (0)::numeric`),
	check("handover_after_collection", sql`(handed_over_at IS NULL) OR (handed_over_at >= collected_at)`),
	check("handover_is_complete", sql`(handed_over_at IS NULL) = (handed_over_to IS NULL)`),
]);

export const jobCardPhoto = pgTable("job_card_photo", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "job_card_photo_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	jobCardId: bigint("job_card_id", { mode: "number" }).notNull(),
	photoPath: text("photo_path").notNull(),
	takenAt: timestamp("taken_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	uploadedBy: bigint("uploaded_by", { mode: "number" }).notNull(),
}, (table) => [
	index("job_card_photo_card_idx").using("btree", table.jobCardId.asc().nullsLast().op("int8_ops"), table.id.asc().nullsLast().op("int8_ops")),
	unique("job_card_photo_photo_path_key").on(table.photoPath),
	check("job_card_photo_photo_path_check", sql`length(TRIM(BOTH FROM photo_path)) > 0`),
]);

export const partnerEquipment = pgTable("partner_equipment", {
	id: integer().primaryKey().generatedAlwaysAsIdentity({ name: "partner_equipment_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 2147483647, cache: 1 }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	partnerId: bigint("partner_id", { mode: "number" }).notNull(),
	machineTypeId: smallint("machine_type_id").notNull(),
	makeModel: text("make_model").notNull(),
	quantity: smallint().notNull(),
	purchaseYear: smallint("purchase_year"),
	registrationNo: text("registration_no"),
	condition: equipmentCondition().notNull(),
	engineHours: numeric("engine_hours", { precision: 9, scale:  1 }),
	lastServiceOn: date("last_service_on"),
	lastServiceEngineHours: numeric("last_service_engine_hours", { precision: 9, scale:  1 }),
	notes: text(),
	status: equipmentStatus().default('pending').notNull(),
	partnerSharePercent: numeric("partner_share_percent", { precision: 5, scale:  2 }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	reviewedBy: bigint("reviewed_by", { mode: "number" }),
	reviewedAt: timestamp("reviewed_at", { withTimezone: true, mode: 'string' }),
	rejectReason: text("reject_reason"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("partner_equipment_partner_idx").using("btree", table.partnerId.asc().nullsLast().op("int8_ops"), table.id.desc().nullsFirst().op("int4_ops")),
	index("partner_equipment_status_idx").using("btree", table.status.asc().nullsLast().op("timestamptz_ops"), table.createdAt.asc().nullsLast().op("timestamptz_ops")),
	check("approval_sets_share", sql`(status = 'approved'::equipment_status) = (partner_share_percent IS NOT NULL)`),
	check("partner_equipment_engine_hours_check", sql`engine_hours >= (0)::numeric`),
	check("partner_equipment_last_service_engine_hours_check", sql`last_service_engine_hours >= (0)::numeric`),
	check("partner_equipment_make_model_check", sql`length(TRIM(BOTH FROM make_model)) > 0`),
	check("partner_equipment_partner_share_percent_check", sql`(partner_share_percent > (0)::numeric) AND (partner_share_percent <= (100)::numeric)`),
	check("partner_equipment_purchase_year_check", sql`(purchase_year >= 1950) AND (purchase_year <= 2100)`),
	check("partner_equipment_quantity_check", sql`(quantity >= 1) AND (quantity <= 20)`),
	check("partner_equipment_registration_no_check", sql`length(TRIM(BOTH FROM registration_no)) > 0`),
	check("rejection_is_explained", sql`(status = 'rejected'::equipment_status) = ((reject_reason IS NOT NULL) AND (length(TRIM(BOTH FROM reject_reason)) > 0))`),
	check("review_names_reviewer", sql`(status = 'pending'::equipment_status) = ((reviewed_by IS NULL) AND (reviewed_at IS NULL))`),
	check("service_not_in_future", sql`last_service_on <= ((created_at AT TIME ZONE 'Asia/Kolkata'::text))::date`),
	check("service_within_meter", sql`last_service_engine_hours <= engine_hours`),
]);

export const partnerPayout = pgTable("partner_payout", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "partner_payout_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	partnerId: bigint("partner_id", { mode: "number" }).notNull(),
	amount: numeric({ precision: 12, scale:  2 }).notNull(),
	paidOn: date("paid_on").notNull(),
	method: paymentMethod().notNull(),
	reference: text(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	recordedBy: bigint("recorded_by", { mode: "number" }).notNull(),
	recordedAt: timestamp("recorded_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("partner_payout_partner_idx").using("btree", table.partnerId.asc().nullsLast().op("date_ops"), table.paidOn.desc().nullsFirst().op("int8_ops"), table.id.desc().nullsFirst().op("date_ops")),
	check("partner_payout_amount_check", sql`amount > (0)::numeric`),
	check("payout_has_reference", sql`(method = 'cash'::payment_method) OR ((reference IS NOT NULL) AND (length(TRIM(BOTH FROM reference)) > 0))`),
]);

export const farmerAccount = pgTable("farmer_account", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	userId: bigint("user_id", { mode: "number" }).primaryKey().notNull(),
	userRole: userRole("user_role").default('farmer').notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	farmerId: bigint("farmer_id", { mode: "number" }).notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	grantedBy: bigint("granted_by", { mode: "number" }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("farmer_account_waiting_idx").using("btree", table.farmerId.asc().nullsLast().op("int8_ops")).where(sql`(granted_by IS NULL)`),
	unique("farmer_account_one_login_per_farmer").on(table.farmerId),
	check("farmer_account_user_role_check", sql`user_role = 'farmer'::user_role`),
]);

export const signupRequest = pgTable("signup_request", {
	id: integer().primaryKey().generatedAlwaysAsIdentity({ name: "signup_request_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 2147483647, cache: 1 }),
	fullName: text("full_name").notNull(),
	phone: text().notNull(),
	role: userRole().notNull(),
	status: signupStatus().default('pending').notNull(),
	hourlyWage: numeric("hourly_wage", { precision: 8, scale:  2 }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	reviewedBy: bigint("reviewed_by", { mode: "number" }),
	reviewedAt: timestamp("reviewed_at", { withTimezone: true, mode: 'string' }),
	rejectReason: text("reject_reason"),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	userId: bigint("user_id", { mode: "number" }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	uniqueIndex("signup_request_one_pending_per_phone").using("btree", table.phone.asc().nullsLast().op("text_ops")).where(sql`(status = 'pending'::signup_status)`),
	index("signup_request_status_idx").using("btree", table.status.asc().nullsLast().op("timestamptz_ops"), table.createdAt.asc().nullsLast().op("enum_ops")),
	unique("signup_request_user_id_key").on(table.userId),
	check("signup_approval_creates_user", sql`(status = 'approved'::signup_status) = (user_id IS NOT NULL)`),
	check("signup_operator_approval_has_wage", sql`(status <> 'approved'::signup_status) OR (role <> 'operator'::user_role) OR (hourly_wage IS NOT NULL)`),
	check("signup_rejection_is_explained", sql`(status = 'rejected'::signup_status) = ((reject_reason IS NOT NULL) AND (length(TRIM(BOTH FROM reject_reason)) > 0))`),
	check("signup_request_full_name_check", sql`length(TRIM(BOTH FROM full_name)) > 0`),
	check("signup_request_hourly_wage_check", sql`hourly_wage >= (0)::numeric`),
	check("signup_request_phone_check", sql`phone ~ '^[6-9][0-9]{9}$'::text`),
	check("signup_request_role_check", sql`role = ANY (ARRAY['staff'::user_role, 'operator'::user_role])`),
	check("signup_review_names_reviewer", sql`(status = 'pending'::signup_status) = ((reviewed_by IS NULL) AND (reviewed_at IS NULL))`),
]);

export const paymentClaim = pgTable("payment_claim", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "payment_claim_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	farmerId: bigint("farmer_id", { mode: "number" }).notNull(),
	amount: numeric({ precision: 12, scale:  2 }).notNull(),
	reference: text().notNull(),
	status: paymentClaimStatus().default('pending').notNull(),
	submittedAt: timestamp("submitted_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	reviewedBy: bigint("reviewed_by", { mode: "number" }),
	reviewedAt: timestamp("reviewed_at", { withTimezone: true, mode: 'string' }),
	rejectReason: text("reject_reason"),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	paymentId: bigint("payment_id", { mode: "number" }),
}, (table) => [
	index("payment_claim_farmer_idx").using("btree", table.farmerId.asc().nullsLast().op("int8_ops"), table.id.desc().nullsFirst().op("int8_ops")),
	index("payment_claim_status_idx").using("btree", table.status.asc().nullsLast().op("enum_ops"), table.id.asc().nullsLast().op("int8_ops")),
	unique("payment_claim_payment_id_key").on(table.paymentId),
	unique("payment_claim_reference_key").on(table.reference),
	check("accepted_claim_has_payment", sql`(status = 'accepted'::payment_claim_status) = (payment_id IS NOT NULL)`),
	check("claim_rejection_is_explained", sql`(status = 'rejected'::payment_claim_status) = ((reject_reason IS NOT NULL) AND (length(TRIM(BOTH FROM reject_reason)) > 0))`),
	check("claim_review_names_reviewer", sql`((status = 'pending'::payment_claim_status) = (reviewed_by IS NULL)) AND ((status = 'pending'::payment_claim_status) = (reviewed_at IS NULL))`),
	check("payment_claim_amount_check", sql`amount > (0)::numeric`),
	check("payment_claim_reference_check", sql`reference ~ '^[A-Z0-9]{6,35}$'::text`),
]);

export const loginSession = pgTable("login_session", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	userId: bigint("user_id", { mode: "number" }).notNull(),
	tokenHash: text("token_hash").notNull(),
	previousHashes: text("previous_hashes").array().default([""]).notNull(),
	rotatedAt: timestamp("rotated_at", { withTimezone: true, mode: 'string' }),
	signedInAt: timestamp("signed_in_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	revokedAt: timestamp("revoked_at", { withTimezone: true, mode: 'string' }),
}, (table) => [
	index("login_session_signed_in_idx").using("btree", table.signedInAt.asc().nullsLast().op("timestamptz_ops")),
	index("login_session_user_idx").using("btree", table.userId.asc().nullsLast().op("int8_ops")),
	check("login_session_previous_has_time", sql`(cardinality(previous_hashes) = 0) = (rotated_at IS NULL)`),
	check("login_session_previous_hashes_check", sql`(array_to_string(previous_hashes, ''::text) ~ '^([0-9a-f]{64})*$'::text) AND (cardinality(previous_hashes) <= 8)`),
	check("login_session_token_hash_check", sql`token_hash ~ '^[0-9a-f]{64}$'::text`),
]);

export const seedApplied = pgTable("seed_applied", {
	file: text().primaryKey().notNull(),
	appliedAt: timestamp("applied_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
});

export const appSettings = pgTable("app_settings", {
	id: boolean().default(true).primaryKey().notNull(),
	mechanicName: text("mechanic_name").notNull(),
	mechanicPhone: text("mechanic_phone").notNull(),
	depotLatitude: numeric("depot_latitude", { precision: 9, scale:  6 }).notNull(),
	depotLongitude: numeric("depot_longitude", { precision: 9, scale:  6 }).notNull(),
}, (table) => [
	check("app_settings_depot_latitude_check", sql`(depot_latitude >= ('-90'::integer)::numeric) AND (depot_latitude <= (90)::numeric)`),
	check("app_settings_depot_longitude_check", sql`(depot_longitude >= ('-180'::integer)::numeric) AND (depot_longitude <= (180)::numeric)`),
	check("app_settings_id_check", sql`CHECK (id)`),
	check("app_settings_mechanic_name_check", sql`length(TRIM(BOTH FROM mechanic_name)) > 0`),
	check("app_settings_mechanic_phone_check", sql`mechanic_phone ~ '^[6-9][0-9]{9}$'::text`),
]);

export const loginAttempt = pgTable("login_attempt", {
	key: text().primaryKey().notNull(),
	tries: integer().notNull(),
	firstAt: timestamp("first_at", { withTimezone: true, mode: 'string' }).notNull(),
});

export const replan = pgTable("replan", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "replan_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	cause: replanCause().notNull(),
	machineId: integer("machine_id"),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	operatorId: bigint("operator_id", { mode: "number" }),
	operatorRole: userRole("operator_role").default('operator').notNull(),
	startsAt: timestamp("starts_at", { withTimezone: true, mode: 'string' }).notNull(),
	endsAt: timestamp("ends_at", { withTimezone: true, mode: 'string' }).notNull(),
	note: text(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	createdBy: bigint("created_by", { mode: "number" }).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	clientKey: uuid("client_key"),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	machineBlockId: bigint("machine_block_id", { mode: "number" }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	operatorBlockId: bigint("operator_block_id", { mode: "number" }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	maintenanceEventId: bigint("maintenance_event_id", { mode: "number" }),
	endedAt: timestamp("ended_at", { withTimezone: true, mode: 'string' }),
}, (table) => [
	unique("replan_client_key_key").on(table.clientKey),
	check("replan_check", sql`ends_at > starts_at`),
	check("replan_names_what_stopped", sql`((cause = 'breakdown'::replan_cause) = (machine_id IS NOT NULL)) AND ((cause = 'leave'::replan_cause) = (operator_id IS NOT NULL))`),
	check("replan_operator_role_check", sql`operator_role = 'operator'::user_role`),
]);

export const replanItem = pgTable("replan_item", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "replan_item_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	replanId: bigint("replan_id", { mode: "number" }).notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	bookingId: bigint("booking_id", { mode: "number" }).notNull(),
	oldStartsAt: timestamp("old_starts_at", { withTimezone: true, mode: 'string' }).notNull(),
	newStartsAt: timestamp("new_starts_at", { withTimezone: true, mode: 'string' }),
	result: replanResult().notNull(),
	reason: text(),
	answer: replanAnswer(),
	answeredAt: timestamp("answered_at", { withTimezone: true, mode: 'string' }),
}, (table) => [
	index("replan_item_booking_idx").using("btree", table.bookingId.asc().nullsLast().op("int8_ops")),
	unique("replan_item_once").on(table.bookingId, table.replanId),
	check("answer_has_time", sql`(answered_at IS NOT NULL) = ((answer IS NOT NULL) AND (answer <> 'waiting'::replan_answer))`),
	check("moved_has_new_time", sql`((result = 'moved'::replan_result) = (new_starts_at IS NOT NULL)) AND ((answer IS NULL) OR ((result = 'moved'::replan_result) AND (new_starts_at <> old_starts_at)))`),
]);

export const replanVillage = pgTable("replan_village", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	replanId: bigint("replan_id", { mode: "number" }).notNull(),
	villageId: integer("village_id").notNull(),
}, (table) => [
	primaryKey({ columns: [table.replanId, table.villageId], name: "replan_village_pkey"}),
]);

export const messageTemplate = pgTable("message_template", {
	code: text().notNull(),
	language: languageCode().notNull(),
	body: text().notNull(),
}, (table) => [
	primaryKey({ columns: [table.code, table.language], name: "message_template_pkey"}),
]);

export const serviceRequirement = pgTable("service_requirement", {
	rentalServiceId: smallint("rental_service_id").notNull(),
	machineTypeId: smallint("machine_type_id").notNull(),
	quantity: smallint().default(1).notNull(),
}, (table) => [
	primaryKey({ columns: [table.machineTypeId, table.rentalServiceId], name: "service_requirement_pkey"}),
	check("service_requirement_quantity_check", sql`quantity > 0`),
]);

export const toolInspection = pgTable("tool_inspection", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	toolCheckoutId: bigint("tool_checkout_id", { mode: "number" }).notNull(),
	stage: inspectionStage().notNull(),
	item: toolCheckItem().notNull(),
	isOk: boolean("is_ok").notNull(),
	note: text(),
}, (table) => [
	primaryKey({ columns: [table.item, table.stage, table.toolCheckoutId], name: "tool_inspection_pkey"}),
	check("problem_is_explained", sql`is_ok OR ((note IS NOT NULL) AND (length(TRIM(BOTH FROM note)) > 0))`),
	check("tool_inspection_note_check", sql`(note IS NULL) OR (length(note) <= 200)`),
]);

export const rainfall = pgTable("rainfall", {
	villageId: integer("village_id").notNull(),
	rainedOn: date("rained_on").notNull(),
	mm: numeric({ precision: 6, scale:  1 }).notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	enteredBy: bigint("entered_by", { mode: "number" }).notNull(),
	enteredAt: timestamp("entered_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	primaryKey({ columns: [table.rainedOn, table.villageId], name: "rainfall_pkey"}),
	check("rainfall_mm_check", sql`(mm >= (0)::numeric) AND (mm <= (1000)::numeric)`),
]);
export const bookingQueue = pgView("booking_queue", {	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	bookingId: bigint("booking_id", { mode: "number" }),
	rentalServiceId: smallint("rental_service_id"),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	queuePosition: bigint("queue_position", { mode: "number" }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	farmerId: bigint("farmer_id", { mode: "number" }),
	villageId: integer("village_id"),
	preferredDate: date("preferred_date"),
	queuedAt: timestamp("queued_at", { withTimezone: true, mode: 'string' }),
	queuePriority: smallint("queue_priority"),
	queueOverrideReason: text("queue_override_reason"),
	toolKind: toolKind("tool_kind"),
}).as(sql`SELECT b.id AS booking_id, b.rental_service_id, row_number() OVER (PARTITION BY b.rental_service_id, b.tool_kind ORDER BY b.queue_priority DESC, b.queued_at, b.id) AS queue_position, b.farmer_id, f.village_id, b.preferred_date, b.queued_at, b.queue_priority, b.queue_override_reason, b.tool_kind FROM booking b JOIN farmer f ON f.id = b.farmer_id WHERE b.status = 'queued'::booking_status`);

export const farmerBalance = pgView("farmer_balance", {	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	farmerId: bigint("farmer_id", { mode: "number" }),
	fullName: text("full_name"),
	phone: text(),
	villageId: integer("village_id"),
	totalBilled: numeric("total_billed"),
	totalPaid: numeric("total_paid"),
	balanceDue: numeric("balance_due"),
	oldestDueOn: date("oldest_due_on"),
}).as(sql`SELECT f.id AS farmer_id, f.full_name, f.phone, f.village_id, COALESCE(billed.total, 0::numeric) AS total_billed, COALESCE(paid.total, 0::numeric) AS total_paid, COALESCE(billed.total, 0::numeric) - COALESCE(paid.total, 0::numeric) AS balance_due, billed.oldest_due_on FROM farmer f LEFT JOIN ( SELECT i.farmer_id, sum(il.amount) AS total, min(i.due_on) AS oldest_due_on FROM invoice i JOIN invoice_line il ON il.invoice_id = i.id WHERE NOT i.is_void GROUP BY i.farmer_id) billed ON billed.farmer_id = f.id LEFT JOIN ( SELECT payment.farmer_id, sum(payment.amount) AS total FROM payment WHERE payment.cancelled_at IS NULL GROUP BY payment.farmer_id) paid ON paid.farmer_id = f.id`);

export const duesByVillage = pgView("dues_by_village", {	villageId: integer("village_id"),
	villageName: text("village_name"),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	farmersOwing: bigint("farmers_owing", { mode: "number" }),
	amountOwed: numeric("amount_owed"),
}).as(sql`SELECT v.id AS village_id, v.name AS village_name, count(*) FILTER (WHERE fb.balance_due > 0::numeric) AS farmers_owing, COALESCE(sum(fb.balance_due) FILTER (WHERE fb.balance_due > 0::numeric), 0::numeric) AS amount_owed FROM village v LEFT JOIN farmer_balance fb ON fb.village_id = v.id GROUP BY v.id, v.name`);

export const toolCheckoutSettlement = pgView("tool_checkout_settlement", {	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	toolCheckoutId: bigint("tool_checkout_id", { mode: "number" }),
	toolId: integer("tool_id"),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	farmerId: bigint("farmer_id", { mode: "number" }),
	dueBackAt: timestamp("due_back_at", { withTimezone: true, mode: 'string' }),
	returnedAt: timestamp("returned_at", { withTimezone: true, mode: 'string' }),
	isOverdueNow: boolean("is_overdue_now"),
	lateDays: integer("late_days"),
	lateFee: numeric("late_fee"),
	damageCharge: numeric("damage_charge", { precision: 8, scale:  2 }),
	depositAmount: numeric("deposit_amount", { precision: 8, scale:  2 }),
	refundDue: numeric("refund_due"),
	shortfallToKhata: numeric("shortfall_to_khata"),
}).as(sql`SELECT id AS tool_checkout_id, tool_id, farmer_id, due_back_at, returned_at, returned_at IS NULL AND now() > due_back_at AS is_overdue_now, GREATEST(ceil(EXTRACT(epoch FROM COALESCE(returned_at, now()) - due_back_at) / 86400::numeric), 0::numeric)::integer AS late_days, GREATEST(ceil(EXTRACT(epoch FROM COALESCE(returned_at, now()) - due_back_at) / 86400::numeric), 0::numeric) * daily_rate AS late_fee, damage_charge, deposit_amount, GREATEST(deposit_amount - GREATEST(ceil(EXTRACT(epoch FROM COALESCE(returned_at, now()) - due_back_at) / 86400::numeric), 0::numeric) * daily_rate - damage_charge, 0::numeric) AS refund_due, GREATEST(GREATEST(ceil(EXTRACT(epoch FROM COALESCE(returned_at, now()) - due_back_at) / 86400::numeric), 0::numeric) * daily_rate + damage_charge - deposit_amount, 0::numeric) AS shortfall_to_khata FROM tool_checkout tc`);

export const jobCardBillable = pgView("job_card_billable", {	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	jobCardId: bigint("job_card_id", { mode: "number" }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	bookingId: bigint("booking_id", { mode: "number" }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	farmerId: bigint("farmer_id", { mode: "number" }),
	billingUnit: billingUnit("billing_unit"),
	quotedRate: numeric("quoted_rate", { precision: 10, scale:  2 }),
	meterHours: numeric("meter_hours"),
	downtimeHours: numeric("downtime_hours"),
	billableQuantity: numeric("billable_quantity"),
	minimumCharge: numeric("minimum_charge", { precision: 10, scale:  2 }),
	minimumChargeAdjustment: numeric("minimum_charge_adjustment"),
	billableAmount: numeric("billable_amount"),
}).as(sql`SELECT jc.id AS job_card_id, b.id AS booking_id, b.farmer_id, rs.billing_unit, b.quoted_rate, jc.hour_meter_end - jc.hour_meter_start AS meter_hours, round(jc.downtime_minutes::numeric / 60.0, 2) AS downtime_hours, q.billable_quantity, m.minimum_charge, GREATEST(m.minimum_charge - round(q.billable_quantity * b.quoted_rate, 2), 0::numeric) AS minimum_charge_adjustment, GREATEST(round(q.billable_quantity * b.quoted_rate, 2), m.minimum_charge) AS billable_amount FROM job_card jc JOIN booking b ON b.id = jc.booking_id JOIN rental_service rs ON rs.id = b.rental_service_id CROSS JOIN LATERAL ( SELECT CASE rs.billing_unit WHEN 'hour'::billing_unit THEN GREATEST(round(jc.hour_meter_end - jc.hour_meter_start - CASE WHEN jc.stuck_engine_on THEN jc.downtime_minutes::numeric / 60.0 ELSE 0::numeric END, 2), 0::numeric) WHEN 'acre'::billing_unit THEN jc.area_covered_acres ELSE NULL::numeric END AS billable_quantity) q CROSS JOIN LATERAL ( SELECT CASE WHEN (EXISTS ( SELECT 1 FROM booking next WHERE next.continues_booking_id = b.id AND next.status <> 'cancelled'::booking_status)) THEN 0::numeric(10,2) ELSE b.minimum_charge END AS minimum_charge) m WHERE jc.farmer_confirmed_at IS NOT NULL`);

export const sparePartStock = pgView("spare_part_stock", {	sparePartId: integer("spare_part_id"),
	partNo: text("part_no"),
	name: text(),
	machineTypeId: smallint("machine_type_id"),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	onHand: bigint("on_hand", { mode: "number" }),
	reorderLevel: integer("reorder_level"),
	needsReorder: boolean("needs_reorder"),
}).as(sql`SELECT sp.id AS spare_part_id, sp.part_no, sp.name, sp.machine_type_id, COALESCE(sum(spm.quantity), 0::bigint) AS on_hand, sp.reorder_level, COALESCE(sum(spm.quantity), 0::bigint) <= sp.reorder_level AS needs_reorder FROM spare_part sp LEFT JOIN spare_part_movement spm ON spm.spare_part_id = sp.id GROUP BY sp.id`);

export const machineDieselCheck = pgView("machine_diesel_check", {	machineId: integer("machine_id"),
	code: text(),
	weekStarting: date("week_starting"),
	litresFilled: numeric("litres_filled"),
	engineHoursBetweenFills: numeric("engine_hours_between_fills"),
	litresPerHour: numeric("litres_per_hour"),
}).as(sql`SELECT m.id AS machine_id, m.code, date_trunc('week'::text, fl.filled_at)::date AS week_starting, sum(fl.litres) AS litres_filled, max(fl.engine_hours_at_fill) - min(fl.engine_hours_at_fill) AS engine_hours_between_fills, round(sum(fl.litres) / NULLIF(max(fl.engine_hours_at_fill) - min(fl.engine_hours_at_fill), 0::numeric), 2) AS litres_per_hour FROM fuel_log fl JOIN machine m ON m.id = fl.machine_id GROUP BY m.id, m.code, (date_trunc('week'::text, fl.filled_at))`);

export const machineProfit = pgView("machine_profit", {	machineId: integer("machine_id"),
	code: text(),
	income: numeric(),
	dieselCost: numeric("diesel_cost"),
	repairCost: numeric("repair_cost"),
	otherCost: numeric("other_cost"),
	profit: numeric(),
	hoursWorked: numeric("hours_worked"),
}).as(sql`SELECT m.id AS machine_id, m.code, COALESCE(income.amount, 0::numeric) AS income, COALESCE(fuel.amount, 0::numeric) AS diesel_cost, COALESCE(repair.amount, 0::numeric) AS repair_cost, COALESCE(other.amount, 0::numeric) AS other_cost, COALESCE(income.amount, 0::numeric) - COALESCE(fuel.amount, 0::numeric) - COALESCE(repair.amount, 0::numeric) - COALESCE(other.amount, 0::numeric) AS profit, COALESCE(worked.hours, 0::numeric) AS hours_worked FROM machine m LEFT JOIN ( SELECT jc.machine_id, sum(il.amount) AS amount FROM invoice_line il JOIN invoice i ON i.id = il.invoice_id AND NOT i.is_void JOIN job_card jc ON jc.id = il.job_card_id GROUP BY jc.machine_id) income ON income.machine_id = m.id LEFT JOIN ( SELECT fuel_log.machine_id, sum(fuel_log.amount) AS amount FROM fuel_log GROUP BY fuel_log.machine_id) fuel ON fuel.machine_id = m.id LEFT JOIN ( SELECT me.machine_id, sum(me.labour_cost) + COALESCE(sum(parts.cost), 0::numeric) AS amount FROM maintenance_event me LEFT JOIN ( SELECT spare_part_movement.maintenance_event_id, sum((- spare_part_movement.quantity)::numeric * spare_part_movement.unit_cost) AS cost FROM spare_part_movement WHERE spare_part_movement.kind = 'used'::part_movement_kind GROUP BY spare_part_movement.maintenance_event_id) parts ON parts.maintenance_event_id = me.id GROUP BY me.machine_id) repair ON repair.machine_id = m.id LEFT JOIN ( SELECT expense.machine_id, sum(expense.amount) AS amount FROM expense WHERE expense.machine_id IS NOT NULL GROUP BY expense.machine_id) other ON other.machine_id = m.id LEFT JOIN ( SELECT job_card.machine_id, sum(job_card.hour_meter_end - job_card.hour_meter_start) AS hours FROM job_card WHERE job_card.hour_meter_end IS NOT NULL GROUP BY job_card.machine_id) worked ON worked.machine_id = m.id`);

export const operatorHours = pgView("operator_hours", {	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	operatorId: bigint("operator_id", { mode: "number" }),
	workDate: date("work_date"),
	meterHours: numeric("meter_hours"),
	clockHours: numeric("clock_hours", { precision: 7, scale:  2 }),
}).as(sql`SELECT operator_id, started_at::date AS work_date, sum(hour_meter_end - hour_meter_start) AS meter_hours, sum(EXTRACT(epoch FROM ended_at - started_at) / 3600::numeric)::numeric(7,2) AS clock_hours FROM job_card jc WHERE ended_at IS NOT NULL GROUP BY operator_id, (started_at::date)`);

export const operatorJob = pgView("operator_job", {	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	operatorId: bigint("operator_id", { mode: "number" }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	bookingId: bigint("booking_id", { mode: "number" }),
	startsAt: timestamp("starts_at", { withTimezone: true, mode: 'string' }),
	endsAt: timestamp("ends_at", { withTimezone: true, mode: 'string' }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	farmerId: bigint("farmer_id", { mode: "number" }),
	farmerName: text("farmer_name"),
	farmerPhone: text("farmer_phone"),
	fieldLabel: text("field_label"),
	areaAcres: numeric("area_acres", { precision: 7, scale:  2 }),
	villageName: text("village_name"),
	villageNameHi: text("village_name_hi"),
	serviceName: text("service_name"),
	serviceNameHi: text("service_name_hi"),
	billingUnit: billingUnit("billing_unit"),
	machineId: integer("machine_id"),
	machineCode: text("machine_code"),
	machineEngineHours: numeric("machine_engine_hours", { precision: 9, scale:  1 }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	jobCardId: bigint("job_card_id", { mode: "number" }),
	jobStartedAt: timestamp("job_started_at", { withTimezone: true, mode: 'string' }),
	jobEndedAt: timestamp("job_ended_at", { withTimezone: true, mode: 'string' }),
	jobConfirmedAt: timestamp("job_confirmed_at", { withTimezone: true, mode: 'string' }),
}).as(sql`SELECT os.operator_id, b.id AS booking_id, os.starts_at, os.ends_at, f.id AS farmer_id, f.full_name AS farmer_name, f.phone AS farmer_phone, fl.label AS field_label, fl.area_acres, v.name AS village_name, v.name_hi AS village_name_hi, rs.name AS service_name, rs.name_hi AS service_name_hi, rs.billing_unit, ms.machine_id, m.code AS machine_code, m.engine_hours AS machine_engine_hours, jc.id AS job_card_id, jc.started_at AS job_started_at, jc.ended_at AS job_ended_at, jc.farmer_confirmed_at AS job_confirmed_at FROM operator_schedule os JOIN booking b ON b.id = os.booking_id JOIN farmer f ON f.id = b.farmer_id JOIN field fl ON fl.id = b.field_id JOIN village v ON v.id = fl.village_id JOIN rental_service rs ON rs.id = b.rental_service_id JOIN machine_schedule ms ON ms.booking_id = b.id AND ms.kind = 'job'::machine_block_kind AND NOT ms.is_cancelled AND tstzrange(ms.starts_at, ms.ends_at, '[)'::text) && tstzrange(os.starts_at, os.ends_at, '[)'::text) JOIN machine m ON m.id = ms.machine_id JOIN machine_type mt ON mt.id = m.machine_type_id AND mt.has_engine LEFT JOIN job_card jc ON jc.booking_id = b.id WHERE os.kind = 'job'::operator_block_kind AND NOT os.is_cancelled AND b.status <> 'cancelled'::booking_status`);

export const machineServiceDue = pgView("machine_service_due", {	machineId: integer("machine_id"),
	code: text(),
	machineType: text("machine_type"),
	engineHours: numeric("engine_hours", { precision: 9, scale:  1 }),
	lastServiceEngineHours: numeric("last_service_engine_hours", { precision: 9, scale:  1 }),
	serviceIntervalHours: integer("service_interval_hours"),
	hoursSinceService: numeric("hours_since_service"),
	hoursOverdue: numeric("hours_overdue"),
	isDue: boolean("is_due"),
}).as(sql`SELECT m.id AS machine_id, m.code, mt.code AS machine_type, m.engine_hours, m.last_service_engine_hours, COALESCE(m.service_interval_hours, mt.service_interval_hours) AS service_interval_hours, m.engine_hours - m.last_service_engine_hours AS hours_since_service, m.engine_hours - m.last_service_engine_hours - COALESCE(m.service_interval_hours, mt.service_interval_hours)::numeric AS hours_overdue, (m.engine_hours - m.last_service_engine_hours) >= COALESCE(m.service_interval_hours, mt.service_interval_hours)::numeric AS is_due FROM machine m JOIN machine_type mt ON mt.id = m.machine_type_id WHERE mt.has_engine AND m.status <> 'retired'::machine_status`);

export const machineServiceBudget = pgView("machine_service_budget", {	machineId: integer("machine_id"),
	code: text(),
	serviceIntervalHours: integer("service_interval_hours"),
	hoursSinceService: numeric("hours_since_service"),
	plannedHours: numeric("planned_hours"),
	hoursLeft: numeric("hours_left"),
}).as(sql`SELECT m.id AS machine_id, m.code, COALESCE(m.service_interval_hours, mt.service_interval_hours) AS service_interval_hours, m.engine_hours - m.last_service_engine_hours AS hours_since_service, round(machine_planned_engine_hours(m.id), 2) AS planned_hours, round(COALESCE(m.service_interval_hours, mt.service_interval_hours)::numeric - (m.engine_hours - m.last_service_engine_hours) - machine_planned_engine_hours(m.id), 2) AS hours_left FROM machine m JOIN machine_type mt ON mt.id = m.machine_type_id WHERE mt.has_engine AND m.status <> 'retired'::machine_status`);

export const partnerWalletLine = pgView("partner_wallet_line", {	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	partnerId: bigint("partner_id", { mode: "number" }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	invoiceLineId: bigint("invoice_line_id", { mode: "number" }),
	invoiceNo: text("invoice_no"),
	issuedOn: date("issued_on"),
	machineId: integer("machine_id"),
	machineCode: text("machine_code"),
	description: text(),
	lineAmount: numeric("line_amount", { precision: 12, scale:  2 }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	machines: bigint({ mode: "number" }),
	partnerSharePercent: numeric("partner_share_percent", { precision: 5, scale:  2 }),
	partnerAmount: numeric("partner_amount"),
}).as(sql`WITH job_machine AS ( SELECT DISTINCT machine_schedule.booking_id, machine_schedule.machine_id FROM machine_schedule WHERE machine_schedule.kind = 'job'::machine_block_kind AND NOT machine_schedule.is_cancelled ), job_share AS ( SELECT job_machine.booking_id, job_machine.machine_id, count(*) OVER (PARTITION BY job_machine.booking_id) AS machines FROM job_machine ) SELECT pe.partner_id, il.id AS invoice_line_id, i.invoice_no, i.issued_on, m.id AS machine_id, m.code AS machine_code, il.description, il.amount AS line_amount, js.machines, pe.partner_share_percent, round(il.amount / js.machines::numeric * pe.partner_share_percent / 100::numeric, 2) AS partner_amount FROM invoice_line il JOIN invoice i ON i.id = il.invoice_id AND NOT i.is_void JOIN job_card jc ON jc.id = il.job_card_id JOIN job_share js ON js.booking_id = jc.booking_id JOIN machine m ON m.id = js.machine_id JOIN partner_equipment pe ON pe.id = m.partner_equipment_id`);

export const partnerWallet = pgView("partner_wallet", {	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	partnerId: bigint("partner_id", { mode: "number" }),
	earned: numeric({ precision: 12, scale:  2 }),
	paidOut: numeric("paid_out", { precision: 12, scale:  2 }),
	balance: numeric({ precision: 12, scale:  2 }),
}).as(sql`SELECT p.user_id AS partner_id, COALESCE(earned.amount, 0::numeric)::numeric(12,2) AS earned, COALESCE(paid.amount, 0::numeric)::numeric(12,2) AS paid_out, (COALESCE(earned.amount, 0::numeric) - COALESCE(paid.amount, 0::numeric))::numeric(12,2) AS balance FROM partner p LEFT JOIN ( SELECT partner_wallet_line.partner_id, sum(partner_wallet_line.partner_amount) AS amount FROM partner_wallet_line GROUP BY partner_wallet_line.partner_id) earned ON earned.partner_id = p.user_id LEFT JOIN ( SELECT partner_payout.partner_id, sum(partner_payout.amount) AS amount FROM partner_payout GROUP BY partner_payout.partner_id) paid ON paid.partner_id = p.user_id`);