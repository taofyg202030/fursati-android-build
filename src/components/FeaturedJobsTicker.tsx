import { useEffect, useState } from "react";
import { Megaphone, ChevronLeft } from "lucide-react";
import { supabase } from "../lib/supabase";

type PromotedJob = { id: string; title: string; organization_name: string; city: string };

export default function FeaturedJobsTicker({ onSelect }: { onSelect: (title: string) => void }) {
  const [items, setItems] = useState<PromotedJob[]>([]);
  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!supabase) return;
      const { data, error } = await supabase.from("public_job_listings")
        .select("id,title,organization_name,city,is_promoted,promoted_at")
        .eq("is_promoted", true)
        .order("promoted_at", { ascending: false })
        .limit(12);
      if (active && !error) setItems((data ?? []) as PromotedJob[]);
    };
    void load();
    const refresh = () => { void load(); };
    window.addEventListener("fursati-promoted-job-updated", refresh);
    const timer = window.setInterval(refresh, 30000);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("fursati-promoted-job-updated", refresh); };
  }, []);
  if (!items.length) return null;
  return <section className="featured-ticker" aria-label="الوظائف المروّجة">
    <div className="featured-ticker-heading"><Megaphone size={16}/><strong>وظائف مروّجة</strong></div>
    <div className="featured-ticker-list">{items.map(job => <button key={job.id} className="featured-ticker-item" onClick={() => onSelect(job.title)}>
      <span>{job.title}</span><small>{job.organization_name} · {job.city}</small><ChevronLeft size={14}/>
    </button>)}</div>
  </section>;
}
