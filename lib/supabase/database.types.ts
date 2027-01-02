
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "drafts": {
                  Row: {
                    "content": string,"created_at": string,"created_by": string | null,"id": string,"instructions": string | null,"signal_id": string,"tone": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "content": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"instructions"?: string | null,"signal_id": string,"tone"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "content"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"instructions"?: string | null,"signal_id"?: string,"tone"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "drafts_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "drafts_signal_id_fkey"
      columns: ["signal_id"]
isOneToOne: false
      referencedRelation: "signals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "drafts_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"keywords": {
                  Row: {
                    "created_at": string,"id": string,"kind": Database["public"]['Enums']["keyword_kind"],"term": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"kind"?: Database["public"]['Enums']["keyword_kind"],"term": string,"workspace_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"kind"?: Database["public"]['Enums']["keyword_kind"],"term"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "keywords_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "avatar_url": string | null,"created_at": string,"email": string,"full_name": string | null,"id": string,"onboarded_at": string | null,"plan": Database["public"]['Enums']["plan_tier"],"plan_ends_at": string | null,"plan_renews_at": string | null,"plan_status": string,"polar_customer_id": string | null,"polar_product_id": string | null,"polar_subscription_id": string | null,"polar_synced_at": string | null,"updated_at": string,"effective_plan": Database["public"]['Enums']["plan_tier"] | null
                  }
                  ComputedFields: "effective_plan"
                  Insert: {
                    "avatar_url"?: string | null,"created_at"?: string,"email": string,"full_name"?: string | null,"id": string,"onboarded_at"?: string | null,"plan"?: Database["public"]['Enums']["plan_tier"],"plan_ends_at"?: string | null,"plan_renews_at"?: string | null,"plan_status"?: string,"polar_customer_id"?: string | null,"polar_product_id"?: string | null,"polar_subscription_id"?: string | null,"polar_synced_at"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "avatar_url"?: string | null,"created_at"?: string,"email"?: string,"full_name"?: string | null,"id"?: string,"onboarded_at"?: string | null,"plan"?: Database["public"]['Enums']["plan_tier"],"plan_ends_at"?: string | null,"plan_renews_at"?: string | null,"plan_status"?: string,"polar_customer_id"?: string | null,"polar_product_id"?: string | null,"polar_subscription_id"?: string | null,"polar_synced_at"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"scan_runs": {
                  Row: {
                    "by_platform": NonNullable<Json>,"created_at": string,"created_by": string | null,"errors": NonNullable<Json>,"fetched": number,"filtered": NonNullable<Json>,"finished_at": string | null,"id": string,"inserted": number,"matched": number,"skipped": number,"started_at": string | null,"status": Database["public"]['Enums']["scan_status"],"trigger": Database["public"]['Enums']["scan_trigger"],"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "by_platform"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"errors"?: NonNullable<Json>,"fetched"?: number,"filtered"?: NonNullable<Json>,"finished_at"?: string | null,"id"?: string,"inserted"?: number,"matched"?: number,"skipped"?: number,"started_at"?: string | null,"status"?: Database["public"]['Enums']["scan_status"],"trigger": Database["public"]['Enums']["scan_trigger"],"workspace_id": string
                  }
                  Update: {
                    "by_platform"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"errors"?: NonNullable<Json>,"fetched"?: number,"filtered"?: NonNullable<Json>,"finished_at"?: string | null,"id"?: string,"inserted"?: number,"matched"?: number,"skipped"?: number,"started_at"?: string | null,"status"?: Database["public"]['Enums']["scan_status"],"trigger"?: Database["public"]['Enums']["scan_trigger"],"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "scan_runs_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "scan_runs_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"search_stats": {
                  Row: {
                    "credits_used": number,"empty_streak": number,"kept": number,"last_searched_at": string | null,"last_useful_at": string | null,"next_search_at": string | null,"platform": Database["public"]['Enums']["platform"],"returned": number,"searches": number,"term": string,"updated_at": string,"useful": number,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "credits_used"?: number,"empty_streak"?: number,"kept"?: number,"last_searched_at"?: string | null,"last_useful_at"?: string | null,"next_search_at"?: string | null,"platform": Database["public"]['Enums']["platform"],"returned"?: number,"searches"?: number,"term": string,"updated_at"?: string,"useful"?: number,"workspace_id": string
                  }
                  Update: {
                    "credits_used"?: number,"empty_streak"?: number,"kept"?: number,"last_searched_at"?: string | null,"last_useful_at"?: string | null,"next_search_at"?: string | null,"platform"?: Database["public"]['Enums']["platform"],"returned"?: number,"searches"?: number,"term"?: string,"updated_at"?: string,"useful"?: number,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "search_stats_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"signals": {
                  Row: {
                    "alerted_at": string | null,"also_in": (string)[],"author_avatar": string | null,"author_handle": string | null,"author_name": string | null,"author_url": string | null,"community": string | null,"content": string,"content_key": string | null,"created_at": string,"details": NonNullable<Json>,"engagement": NonNullable<Json>,"external_id": string,"id": string,"intent": Database["public"]['Enums']["intent_type"] | null,"matched_keywords": (string)[],"notes": string | null,"platform": Database["public"]['Enums']["platform"],"posted_at": string | null,"replied_at": string | null,"scan_run_id": string | null,"score": number | null,"score_reason": string | null,"status": Database["public"]['Enums']["signal_status"],"title": string | null,"updated_at": string,"url": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "alerted_at"?: string | null,"also_in"?: (string)[],"author_avatar"?: string | null,"author_handle"?: string | null,"author_name"?: string | null,"author_url"?: string | null,"community"?: string | null,"content": string,"content_key"?: string | null,"created_at"?: string,"details"?: NonNullable<Json>,"engagement"?: NonNullable<Json>,"external_id": string,"id"?: string,"intent"?: Database["public"]['Enums']["intent_type"] | null,"matched_keywords"?: (string)[],"notes"?: string | null,"platform": Database["public"]['Enums']["platform"],"posted_at"?: string | null,"replied_at"?: string | null,"scan_run_id"?: string | null,"score"?: number | null,"score_reason"?: string | null,"status"?: Database["public"]['Enums']["signal_status"],"title"?: string | null,"updated_at"?: string,"url"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "alerted_at"?: string | null,"also_in"?: (string)[],"author_avatar"?: string | null,"author_handle"?: string | null,"author_name"?: string | null,"author_url"?: string | null,"community"?: string | null,"content"?: string,"content_key"?: string | null,"created_at"?: string,"details"?: NonNullable<Json>,"engagement"?: NonNullable<Json>,"external_id"?: string,"id"?: string,"intent"?: Database["public"]['Enums']["intent_type"] | null,"matched_keywords"?: (string)[],"notes"?: string | null,"platform"?: Database["public"]['Enums']["platform"],"posted_at"?: string | null,"replied_at"?: string | null,"scan_run_id"?: string | null,"score"?: number | null,"score_reason"?: string | null,"status"?: Database["public"]['Enums']["signal_status"],"title"?: string | null,"updated_at"?: string,"url"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "signals_scan_run_id_fkey"
      columns: ["scan_run_id"]
isOneToOne: false
      referencedRelation: "scan_runs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "signals_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"usage_counters": {
                  Row: {
                    "drafts": number,"manual_scans": number,"period": string,"searches": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "drafts"?: number,"manual_scans"?: number,"period": string,"searches"?: number,"user_id": string
                  }
                  Update: {
                    "drafts"?: number,"manual_scans"?: number,"period"?: string,"searches"?: number,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "usage_counters_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"workspace_invites": {
                  Row: {
                    "accepted_at": string | null,"created_at": string,"email": string,"id": string,"invited_by": string | null,"role": Database["public"]['Enums']["member_role"],"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"created_at"?: string,"email": string,"id"?: string,"invited_by"?: string | null,"role"?: Database["public"]['Enums']["member_role"],"workspace_id": string
                  }
                  Update: {
                    "accepted_at"?: string | null,"created_at"?: string,"email"?: string,"id"?: string,"invited_by"?: string | null,"role"?: Database["public"]['Enums']["member_role"],"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "workspace_invites_invited_by_fkey"
      columns: ["invited_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "workspace_invites_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"workspace_members": {
                  Row: {
                    "created_at": string,"role": Database["public"]['Enums']["member_role"],"user_id": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"role"?: Database["public"]['Enums']["member_role"],"user_id": string,"workspace_id": string
                  }
                  Update: {
                    "created_at"?: string,"role"?: Database["public"]['Enums']["member_role"],"user_id"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "workspace_members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "workspace_members_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"workspaces": {
                  Row: {
                    "alert_min_score": number,"auto_scan": boolean,"competitors": (string)[],"created_at": string,"email_digest": boolean,"excluded_communities": (string)[],"id": string,"ideal_customer": string | null,"last_digest_at": string | null,"last_scan_at": string | null,"min_score": number,"name": string,"next_scan_at": string | null,"not_offered": string | null,"offer_summary": string | null,"owner_id": string,"pain_points": (string)[],"persona": Database["public"]['Enums']["persona"],"platforms": (Database["public"]['Enums']["platform"])[],"product_name": string | null,"reply_signature": string | null,"reply_tone": string,"scan_lock_until": string | null,"search_plan": Json | null,"service_area": string | null,"slack_webhook_url": string | null,"updated_at": string,"website_url": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "alert_min_score"?: number,"auto_scan"?: boolean,"competitors"?: (string)[],"created_at"?: string,"email_digest"?: boolean,"excluded_communities"?: (string)[],"id"?: string,"ideal_customer"?: string | null,"last_digest_at"?: string | null,"last_scan_at"?: string | null,"min_score"?: number,"name": string,"next_scan_at"?: string | null,"not_offered"?: string | null,"offer_summary"?: string | null,"owner_id": string,"pain_points"?: (string)[],"persona"?: Database["public"]['Enums']["persona"],"platforms"?: (Database["public"]['Enums']["platform"])[],"product_name"?: string | null,"reply_signature"?: string | null,"reply_tone"?: string,"scan_lock_until"?: string | null,"search_plan"?: Json | null,"service_area"?: string | null,"slack_webhook_url"?: string | null,"updated_at"?: string,"website_url"?: string | null
                  }
                  Update: {
                    "alert_min_score"?: number,"auto_scan"?: boolean,"competitors"?: (string)[],"created_at"?: string,"email_digest"?: boolean,"excluded_communities"?: (string)[],"id"?: string,"ideal_customer"?: string | null,"last_digest_at"?: string | null,"last_scan_at"?: string | null,"min_score"?: number,"name"?: string,"next_scan_at"?: string | null,"not_offered"?: string | null,"offer_summary"?: string | null,"owner_id"?: string,"pain_points"?: (string)[],"persona"?: Database["public"]['Enums']["persona"],"platforms"?: (Database["public"]['Enums']["platform"])[],"product_name"?: string | null,"reply_signature"?: string | null,"reply_tone"?: string,"scan_lock_until"?: string | null,"search_plan"?: Json | null,"service_area"?: string | null,"slack_webhook_url"?: string | null,"updated_at"?: string,"website_url"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "workspaces_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "claim_due_workspaces":
{ Args: { "p_limit"?: number }; Returns: {
              "alert_min_score": number,
"auto_scan": boolean,
"competitors": (string)[],
"created_at": string,
"email_digest": boolean,
"excluded_communities": (string)[],
"id": string,
"ideal_customer": string | null,
"last_digest_at": string | null,
"last_scan_at": string | null,
"min_score": number,
"name": string,
"next_scan_at": string | null,
"not_offered": string | null,
"offer_summary": string | null,
"owner_id": string,
"pain_points": (string)[],
"persona": Database["public"]['Enums']["persona"],
"platforms": (Database["public"]['Enums']["platform"])[],
"product_name": string | null,
"reply_signature": string | null,
"reply_tone": string,
"scan_lock_until": string | null,
"search_plan": Json | null,
"service_area": string | null,
"slack_webhook_url": string | null,
"updated_at": string,
"website_url": string | null
            }[]
                          SetofOptions: {
        from: "*"
        to: "workspaces"
        isOneToOne: false
        isSetofReturn: true
      } },
"claim_ops_alert":
{ Args: { "p_every": string,"p_key": string }; Returns: boolean
                           },
"consume_rate":
{ Args: { "p_key": string,"p_max": number,"p_window": string }; Returns: boolean
                           },
"consume_usage":
{ Args: { "p_kind": string,"p_limit": number,"p_user": string }; Returns: boolean
                           },
"effective_plan":
{ Args: { "p": Omit<Database["public"]['Tables']["profiles"]['Row'], Database["public"]['Tables']["profiles"]['ComputedFields']> }; Returns: Database["public"]['Enums']["plan_tier"]
                           },
"provider_spend_since":
{ Args: { "p_from": string }; Returns: {
              "cached": number,"provider": string,"spent": number
            }[]
                           },
"purge_expired":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"record_cache_hits":
{ Args: { "p_hits": number,"p_provider": string }; Returns: undefined
                           },
"release_ops_alert":
{ Args: { "p_key": string }; Returns: undefined
                           },
"release_provider_spend":
{ Args: { "p_amount": number,"p_provider": string }; Returns: undefined
                           },
"release_searches":
{ Args: { "p_count": number,"p_user": string }; Returns: undefined
                           },
"reserve_provider_spend":
{ Args: { "p_amount": number,"p_cap": number,"p_provider": string }; Returns: boolean
                           },
"reserve_searches":
{ Args: { "p_limit": number,"p_user": string,"p_want": number }; Returns: number
                           },
"source_cache_get":
{ Args: { "p_key": string }; Returns: Json
                           },
"source_cache_put":
{ Args: { "p_body": Json,"p_key": string,"p_provider": string,"p_ttl": string }; Returns: undefined
                           },
"workspace_daily_stats":
{ Args: { "p_days"?: number,"p_workspace": string }; Returns: {
              "day": string,"high_intent": number,"platform": Database["public"]['Enums']["platform"],"total": number
            }[]
                           },
"workspace_keyword_stats":
{ Args: { "p_days"?: number,"p_workspace": string }; Returns: {
              "engaged": number,"high_intent": number,"keyword": string,"total": number
            }[]
                           },
"workspace_status_counts":
{ Args: { "p_days"?: number,"p_workspace": string }; Returns: {
              "status": Database["public"]['Enums']["signal_status"],"total": number
            }[]
                           }
          }
          Enums: {
            "intent_type": "buying"|"recommendation"|"hiring"|"competitor_pain"|"question"|"other","keyword_kind": "include"|"exclude","member_role": "owner"|"admin"|"member","persona": "freelancer"|"agency"|"saas","plan_tier": "free"|"pro"|"agency","platform": "reddit"|"twitter"|"linkedin"|"hackernews"|"bluesky"|"youtube"|"jobs"|"news","scan_status": "queued"|"running"|"succeeded"|"partial"|"failed","scan_trigger": "manual"|"schedule"|"onboarding","signal_status": "new"|"saved"|"replied"|"conversation"|"won"|"lost"|"archived"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "intent_type": ["buying", "recommendation", "hiring", "competitor_pain", "question", "other"],"keyword_kind": ["include", "exclude"],"member_role": ["owner", "admin", "member"],"persona": ["freelancer", "agency", "saas"],"plan_tier": ["free", "pro", "agency"],"platform": ["reddit", "twitter", "linkedin", "hackernews", "bluesky", "youtube", "jobs", "news"],"scan_status": ["queued", "running", "succeeded", "partial", "failed"],"scan_trigger": ["manual", "schedule", "onboarding"],"signal_status": ["new", "saved", "replied", "conversation", "won", "lost", "archived"]
          }
        }
} as const
