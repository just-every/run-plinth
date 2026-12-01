import type { Stamp } from './model'
export interface TimeRevision { dated_on:string; cost_code:string; activity:string; minutes:number; break_minutes:number; classification:'regular'|'overtime'; reason:string; by:Stamp }
export interface FieldTime { id:string; employee_id:string; entered_by:Stamp; revisions:TimeRevision[]; approval?:{by:Stamp;source_id:string;hour_cents:number;burden_bps:number;amount_cents:number;base_cents:number;burden_cents:number} }
export interface TimeRate { employee_id:string; hour_cents:number; burden_bps:number; overtime_bps:number; reference:string; by:Stamp }
export interface FieldTimeState { site?:import('./field-geofence').TimeFence; location_choices?:import('./field-geofence').LocationChoice[]; entries:FieldTime[]; rates:TimeRate[] }
export interface TimeView extends Omit<FieldTime, 'approval'> {
 approval?: Pick<NonNullable<FieldTime['approval']>, 'by'> & Partial<NonNullable<FieldTime['approval']>>
 can_approve: boolean
}
export interface TimeSheet {
 version: number
 entries: TimeView[]
 cost_codes: string[]
 can_enter: boolean
 can_correct: boolean
 office?: {
  employees: { id: string; name: string }[]
  can_configure_rates: boolean
 }
}
