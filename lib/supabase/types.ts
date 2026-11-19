/**
 * lib/supabase/types.ts
 * Types TypeScript correspondant au schéma Supabase `app_sugu` (Sugu Express).
 * Le projet Supabase est PARTAGÉ avec Biolink ; Biolink vit dans `app_biolink`.
 */

export type Json = string | number | boolean | null | { [key: string]: Json } | Json[];

export type DeliveryStatus =
  | "requested"
  | "pending_company_confirm"
  | "assigned"
  | "delivered"
  | "closed"
  /** Dispatch épuisé : aucune société n'a accepté (W-02/03, BR-05). */
  | "no_capacity"
  /** OTP invalide/indisponible : assistance Support requise (W-06, BR-13). */
  | "otp_pending_support"
  /** Commande retournée au marchand après incident (W-06, BR-12). */
  | "returned"
  /** Commande Biolink annulée avant récupération (migration 010) : la mission meurt avec elle. */
  | "cancelled"
  /** Incident ouvert bloquant le cours normal (W-06, FR-15). */
  | "incident";

/**
 * Personas de l'app. `support` = dev principal (aussi le compte plateforme
 * historique `org`) ; `support_admin` = admin ajouté par le dev principal :
 * il traite les litiges mais ne gère ni les sociétés ni l'équipe (migration 012).
 */
export type PersonaRole = "merchant" | "company" | "employee" | "org" | "support" | "support_admin";
export type ExpressSender = "merchant" | "employee" | "client";
/**
 * Nature d'un fil de discussion. Le coursier n'échange dans l'application
 * qu'avec LE MARCHAND (boutique de retrait) — son client direct chez Sugu
 * Express. Le destinataire de la commande se contacte par téléphone, sans fil
 * intégré : la contrainte de `app_sugu.express_conversations.kind` est donc
 * resserrée à `merchant` (migration 007).
 */
export type ConversationKind = "merchant";
/**
 * Véhicule du coursier : moto (parc réel) ou voiture (optionnelle). Le vélo
 * n'est pas supporté (migration 007) et n'intervient dans aucun calcul
 * (tarif, dispatch, capacité).
 */
export type VehicleType = "moto" | "car";

/** Statut d'approbation d'une société par Sugu (FR-02, W-01). */
export type CompanyStatus = "pending" | "approved" | "suspended";

/** Réponse d'une société à une offre de dispatch (FR-08, BR-05). */
export type OfferResponse = "pending" | "accepted" | "refused" | "expired";

/** État de libération du paiement produit détenu par Sugu (BR-10). */
export type PaymentReleaseState = "held" | "released" | "blocked";

/** Types d'incident confirmés par le PRD (W-06, FR-15). */
export type IncidentType =
  | "client_injoignable"
  | "client_absent_refus"
  | "marchand_indisponible"
  | "commande_incorrecte"
  | "otp_invalide"
  | "securite_vehicule"
  | "autre";

/** Cycle de vie d'un incident (W-06). */
export type IncidentStatus = "open" | "returned_to_merchant" | "resolved";

/** Issue d'un litige clos par le Support (migration 012). */
export type ResolutionKind =
  | "resolved"
  | "no_action"
  | "founded"
  | "payment_released"
  | "payment_blocked"
  | "return_confirmed";

/** Objet visé par une entrée du journal d'audit Support (migration 012). */
export type AuditTarget = "company" | "support_member" | "incident" | "settings";

/** État du rapprochement des espèces (W-07, FR-14). */
export type ReconciliationStatus = "due" | "reconciled" | "discrepancy";

export type Database = {
  app_sugu: {
    Tables: {
      merchants: {
        Row: {
          id: string;
          biolink_store_id: string;
          name: string;
          contact: string | null;
          status: string;
          lat: number | null;
          lng: number | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          biolink_store_id: string;
          name: string;
          contact?: string | null;
          status?: string;
          lat?: number | null;
          lng?: number | null;
          created_at?: string;
        };
        Update: Partial<Database["app_sugu"]["Tables"]["merchants"]["Insert"]>;
      };
      delivery_companies: {
        Row: {
          id: string;
          owner_id: string | null;
          name: string;
          contact: string | null;
          per_km_rate: number;
          min_fee: number;
          monthly_invoice_total: number;
          status: CompanyStatus;
          approved_at: string | null;
          suspended_at: string | null;
          created_at: string;
          manager_name: string | null;
          manager_phone: string | null;
          manager_email: string | null;
          created_by: string | null;
          archived_at: string | null;
        };
        Insert: {
          id?: string;
          owner_id?: string | null;
          name: string;
          contact?: string | null;
          per_km_rate?: number;
          min_fee?: number;
          monthly_invoice_total?: number;
          status?: CompanyStatus;
          approved_at?: string | null;
          suspended_at?: string | null;
          created_at?: string;
          manager_name?: string | null;
          manager_phone?: string | null;
          manager_email?: string | null;
          created_by?: string | null;
          archived_at?: string | null;
        };
        Update: Partial<Database["app_sugu"]["Tables"]["delivery_companies"]["Insert"]>;
      };
      company_locations: {
        Row: {
          company_id: string;
          lat: number;
          lng: number;
          updated_at: string;
        };
        Insert: {
          company_id: string;
          lat: number;
          lng: number;
          updated_at?: string;
        };
        Update: Partial<Database["app_sugu"]["Tables"]["company_locations"]["Insert"]>;
      };
      delivery_employees: {
        Row: {
          id: string;
          company_id: string;
          name: string;
          contact: string | null;
          vehicle_type: VehicleType;
          available: boolean;
          active: boolean;
          deliveries_completed: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          company_id: string;
          name: string;
          contact?: string | null;
          vehicle_type?: VehicleType;
          available?: boolean;
          active?: boolean;
          deliveries_completed?: number;
          created_at?: string;
        };
        Update: Partial<Database["app_sugu"]["Tables"]["delivery_employees"]["Insert"]>;
      };
      orders: {
        Row: {
          id: string;
          biolink_order_id: string;
          merchant_id: string;
          recipient_name: string;
          recipient_phone: string;
          lat: number | null;
          lng: number | null;
          fulfillment_type: "delivery" | "pickup";
          payment_status: string;
          payment_method: string;
          payment_reference: string | null;
          product_total: number;
          delivery_cash: number;
          synced_at: string;
        };
        Insert: {
          id?: string;
          biolink_order_id: string;
          merchant_id: string;
          recipient_name: string;
          recipient_phone: string;
          lat?: number | null;
          lng?: number | null;
          fulfillment_type?: "delivery" | "pickup";
          payment_status?: string;
          payment_method?: string;
          payment_reference?: string | null;
          product_total?: number;
          delivery_cash?: number;
          synced_at?: string;
        };
        Update: Partial<Database["app_sugu"]["Tables"]["orders"]["Insert"]>;
      };
      deliveries: {
        Row: {
          id: string;
          order_id: string;
          distance_km: number | null;
          computed_fee: number | null;
          delivery_company_id: string | null;
          delivery_employee_id: string | null;
          status: DeliveryStatus;
          requested_at: string;
          confirm_deadline: string | null;
          confirmed_at: string | null;
          delivered_at: string | null;
          route_to_pickup_at: string | null;
          picked_up_at: string | null;
          route_to_client_at: string | null;
          otp_verified_at: string | null;
          otp_attempts: number;
          otp_locked_until: string | null;
          payment_release_state: PaymentReleaseState;
          cash_collected: boolean;
          merchant_cash_amount: number;
          merchant_cash_collected: boolean;
          merchant_cash_remitted_at: string | null;
          merchant_cash_remitted_by: string | null;
          returned_at: string | null;
        };
        Insert: {
          id?: string;
          order_id: string;
          distance_km?: number | null;
          computed_fee?: number | null;
          delivery_company_id?: string | null;
          delivery_employee_id?: string | null;
          status?: DeliveryStatus;
          requested_at?: string;
          confirm_deadline?: string | null;
          confirmed_at?: string | null;
          delivered_at?: string | null;
          route_to_pickup_at?: string | null;
          picked_up_at?: string | null;
          route_to_client_at?: string | null;
          otp_verified_at?: string | null;
          otp_attempts?: number;
          otp_locked_until?: string | null;
          payment_release_state?: PaymentReleaseState;
          cash_collected?: boolean;
          merchant_cash_amount?: number;
          merchant_cash_collected?: boolean;
          merchant_cash_remitted_at?: string | null;
          merchant_cash_remitted_by?: string | null;
          returned_at?: string | null;
        };
        Update: Partial<Database["app_sugu"]["Tables"]["deliveries"]["Insert"]>;
      };
      accounts: {
        Row: {
          id: string;
          role: PersonaRole;
          merchant_id: string | null;
          company_id: string | null;
          employee_id: string | null;
          created_at: string;
        };
        Insert: {
          id: string;
          role: PersonaRole;
          merchant_id?: string | null;
          company_id?: string | null;
          employee_id?: string | null;
          created_at?: string;
        };
        Update: Partial<Database["app_sugu"]["Tables"]["accounts"]["Insert"]>;
      };
      platform_settings: {
        Row: {
          id: number;
          confirm_window_minutes: number;
          platform_fee_per_delivery: number;
          offer_window_minutes: number;
          max_distance_km: number;
          support_whatsapp_number: string | null;
        };
        Insert: {
          id?: number;
          confirm_window_minutes?: number;
          platform_fee_per_delivery?: number;
          offer_window_minutes?: number;
          max_distance_km?: number;
          support_whatsapp_number?: string | null;
        };
        Update: Partial<Database["app_sugu"]["Tables"]["platform_settings"]["Insert"]>;
      };
      express_conversations: {
        Row: {
          id: string;
          merchant_id: string;
          employee_id: string;
          delivery_id: string | null;
          kind: ConversationKind;
          created_at: string;
        };
        Insert: {
          id?: string;
          merchant_id: string;
          employee_id: string;
          delivery_id?: string | null;
          kind?: ConversationKind;
          created_at?: string;
        };
        Update: Partial<Database["app_sugu"]["Tables"]["express_conversations"]["Insert"]>;
      };
      express_messages: {
        Row: {
          id: string;
          conversation_id: string;
          sender_role: ExpressSender;
          content: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          conversation_id: string;
          sender_role: ExpressSender;
          content: string;
          created_at?: string;
        };
        Update: Partial<Database["app_sugu"]["Tables"]["express_messages"]["Insert"]>;
      };
      delivery_incidents: {
        Row: {
          id: string;
          delivery_id: string;
          employee_id: string;
          note: string | null;
          type: IncidentType;
          status: IncidentStatus;
          resolved_by: string | null;
          resolution_note: string | null;
          returned_at: string | null;
          merchant_confirmed_at: string | null;
          created_at: string;
          resolved_at: string | null;
          claimed_by: string | null;
          claimed_at: string | null;
          resolution_kind: ResolutionKind | null;
        };
        Insert: {
          id?: string;
          delivery_id: string;
          employee_id: string;
          note?: string | null;
          type?: IncidentType;
          status?: IncidentStatus;
          resolved_by?: string | null;
          resolution_note?: string | null;
          returned_at?: string | null;
          merchant_confirmed_at?: string | null;
          created_at?: string;
          resolved_at?: string | null;
          claimed_by?: string | null;
          claimed_at?: string | null;
          resolution_kind?: ResolutionKind | null;
        };
        Update: Partial<Database["app_sugu"]["Tables"]["delivery_incidents"]["Insert"]>;
      };
      company_service_zones: {
        Row: {
          id: string;
          company_id: string;
          name: string;
          min_lat: number;
          min_lng: number;
          max_lat: number;
          max_lng: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          company_id: string;
          name: string;
          min_lat: number;
          min_lng: number;
          max_lat: number;
          max_lng: number;
          created_at?: string;
        };
        Update: Partial<Database["app_sugu"]["Tables"]["company_service_zones"]["Insert"]>;
      };
      delivery_offers: {
        Row: {
          id: string;
          delivery_id: string;
          company_id: string;
          rank: number;
          score: number | null;
          offered_at: string;
          expires_at: string;
          response: OfferResponse;
          responded_at: string | null;
        };
        Insert: {
          id?: string;
          delivery_id: string;
          company_id: string;
          rank: number;
          score?: number | null;
          offered_at?: string;
          expires_at: string;
          response?: OfferResponse;
          responded_at?: string | null;
        };
        Update: Partial<Database["app_sugu"]["Tables"]["delivery_offers"]["Insert"]>;
      };
      cash_reconciliations: {
        Row: {
          id: string;
          company_id: string;
          delivery_id: string | null;
          employee_id: string;
          expected_amount: number;
          received_amount: number | null;
          discrepancy_reason: string | null;
          status: ReconciliationStatus;
          reconciled_by: string | null;
          reconciled_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          company_id: string;
          delivery_id?: string | null;
          employee_id: string;
          expected_amount?: number;
          received_amount?: number | null;
          discrepancy_reason?: string | null;
          status?: ReconciliationStatus;
          reconciled_by?: string | null;
          reconciled_at?: string | null;
          created_at?: string;
        };
        Update: Partial<Database["app_sugu"]["Tables"]["cash_reconciliations"]["Insert"]>;
      };
      merchant_cash_settlements: {
        Row: {
          id: string;
          delivery_id: string;
          order_id: string;
          merchant_id: string;
          employee_id: string;
          amount: number;
          status: "pending_remittance" | "remitted" | "disputed" | "paid_online";
          collected_at: string;
          remitted_at: string | null;
          payment_reference: string | null;
          notes: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          delivery_id: string;
          order_id: string;
          merchant_id: string;
          employee_id: string;
          amount: number;
          status?: "pending_remittance" | "remitted" | "disputed" | "paid_online";
          collected_at?: string;
          remitted_at?: string | null;
          payment_reference?: string | null;
          notes?: string | null;
          created_at?: string;
        };
        Update: Partial<Database["app_sugu"]["Tables"]["merchant_cash_settlements"]["Insert"]>;
      };
      support_members: {
        Row: {
          id: string;
          display_name: string;
          email: string | null;
          phone: string | null;
          active: boolean;
          created_by: string | null;
          created_at: string;
          deactivated_at: string | null;
        };
        Insert: {
          id: string;
          display_name: string;
          email?: string | null;
          phone?: string | null;
          active?: boolean;
          created_by?: string | null;
          created_at?: string;
          deactivated_at?: string | null;
        };
        Update: Partial<Database["app_sugu"]["Tables"]["support_members"]["Insert"]>;
      };
      support_audit_log: {
        Row: {
          id: string;
          actor_id: string | null;
          actor_name: string;
          actor_role: string;
          action: string;
          target_type: AuditTarget;
          target_id: string | null;
          summary: string;
          details: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          actor_id?: string | null;
          actor_name?: string;
          actor_role?: string;
          action: string;
          target_type: AuditTarget;
          target_id?: string | null;
          summary: string;
          details?: Json;
          created_at?: string;
        };
        Update: Partial<Database["app_sugu"]["Tables"]["support_audit_log"]["Insert"]>;
      };
      delivery_ratings: {
        Row: {
          id: string;
          delivery_id: string;
          employee_id: string;
          rating: number;
          comment: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          delivery_id: string;
          employee_id: string;
          rating: number;
          comment?: string | null;
          created_at?: string;
        };
        Update: Partial<Database["app_sugu"]["Tables"]["delivery_ratings"]["Insert"]>;
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      haversine_km: {
        Args: { lat1: number; lng1: number; lat2: number; lng2: number };
        Returns: number;
      };
      point_in_bbox: {
        Args: {
          lat: number;
          lng: number;
          min_lat: number;
          min_lng: number;
          max_lat: number;
          max_lng: number;
        };
        Returns: boolean;
      };
      in_service_area: {
        Args: { lat: number; lng: number };
        Returns: boolean;
      };
      company_covers: {
        Args: { p_company_id: string; lat: number; lng: number };
        Returns: boolean;
      };
      delivery_fee_for: {
        Args: { distance_km: number };
        Returns: number | null;
      };
      update_company_profile: {
        Args: {
          p_company_id: string;
          p_name: string;
          p_manager_name: string;
          p_manager_phone: string;
          p_contact: string;
          p_location_provided: boolean;
          p_lat: number | null;
          p_lng: number | null;
        };
        Returns: undefined;
      };
    };
    Enums: {
      delivery_status: DeliveryStatus;
      persona_role: PersonaRole;
      express_sender: ExpressSender;
    };
    CompositeTypes: { [_ in never]: never };
  };
};
