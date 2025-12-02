"use client";

import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useRouter } from "next/navigation";
import AdminNavbar from "@/components/AdminNavbar";
import styles from "./AdminMap.module.css";

interface Report {
  id: string | number;
  title: string;
  status: "Reported" | "Processing" | "Resolved" | string;
  location: string;
  latitude?: string | number;
  longitude?: string | number;
  user?: {
    fName?: string;
    lName?: string;
    profilePicture?: {
      url?: string;
      public_id?: string;
    };
  };
  images?: string[];
  image?: string;
}

type StatusFilter = "Reported" | "Processing" | "Resolved" | "All";

const isAwaitingApproval = (status?: string) =>
  typeof status === "string" && status.toLowerCase().includes("awaiting");

const normalizeStatus = (status?: string): Report["status"] => {
  if (!status) return "Reported";
  const lower = status.toLowerCase();
  if (lower.includes("resolve")) return "Resolved";
  if (lower.includes("progress") || lower.includes("process")) return "Processing";
  if (lower.includes("pending") || lower.includes("report")) return "Reported";
  return (status.charAt(0).toUpperCase() + status.slice(1)) as Report["status"];
};

const transformReport = (raw: any, forcedStatus?: Report["status"]): Report => ({
  id: raw?._id ?? raw?.id ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`,
  title: raw?.title ?? raw?.subject ?? "No title",
  status: forcedStatus ?? normalizeStatus(raw?.status),
  location: raw?.location ?? raw?.address ?? "",
  latitude: raw?.latitude ?? raw?.lat ?? "",
  longitude: raw?.longitude ?? raw?.lng ?? "",
  user: raw?.user ?? raw?.reporter ?? undefined,
  images: Array.isArray(raw?.images) ? raw.images : undefined,
  image: typeof raw?.image === "string" ? raw.image : undefined,
});

const extractArray = (payload: unknown): any[] => {
  if (Array.isArray(payload)) return payload;
  if (payload && typeof payload === "object") {
    const maybeData = (payload as Record<string, unknown>).data;
    const maybeReports = (payload as Record<string, unknown>).reports;
    if (Array.isArray(maybeData)) return maybeData;
    if (Array.isArray(maybeReports)) return maybeReports;
  }
  return [];
};

export default function AdminMapPage() {
  const router = useRouter();
  const [reports, setReports] = useState<Report[]>([]);
  const [resolvedReports, setResolvedReports] = useState<Report[]>([]);
  const [stats, setStats] = useState({
    reported: 0,
    processing: 0,
    resolved: 0,
  });
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState<StatusFilter>("All");
  const mapRef = useRef<L.Map | null>(null);
  const defaultProfilePic = "https://cdn-icons-png.flaticon.com/512/149/149071.png";

  // Choose pin icon based on report status
  const getIconByStatus = (status?: string) => {
    const s = (status || "").toLowerCase();
    let iconUrl = "/images/pin_reported.png"; // default: reported / pending
    if (s.includes("resolve")) {
      iconUrl = "/images/pin_resolved.png";
    } else if (s.includes("progress") || s.includes("process")) {
      iconUrl = "/images/pin_inprogress.png";
    } else if (s.includes("pending") || s.includes("report")) {
      iconUrl = "/images/pin_reported.png";
    }
    return L.icon({
      iconUrl,
      // Slightly wider, slightly shorter
      iconSize: [36, 44],
      iconAnchor: [18, 44], // bottom-center
      popupAnchor: [0, -40],
    });
  };

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) {
      router.push('/login');
    }
  }, [router]);

  useEffect(() => {
    document.title = "FixIt PH - Admin Map";
  }, []);

  useEffect(() => {
    const fetchReports = async () => {
      setLoading(true);
      const baseUrl = process.env.NEXT_PUBLIC_API_URL;

      if (!baseUrl) {
        console.error("NEXT_PUBLIC_API_URL is not defined.");
        setReports([]);
        setResolvedReports([]);
        setStats({ reported: 0, processing: 0, resolved: 0 });
        setLoading(false);
        return;
      }

      try {
        const [resAll, resResolved] = await Promise.allSettled([
          fetch(`${baseUrl}/reports`),
          fetch(`${baseUrl}/reports/resolvedReports`),
        ]);

        let allReports: Report[] = [];
        if (resAll.status === "fulfilled" && resAll.value.ok) {
          try {
            const payload = await resAll.value.json();
            const array = extractArray(payload);
            allReports = array.map((item) => transformReport(item));
          } catch (error) {
            console.error("Error parsing reports payload:", error);
          }
        }

        setReports(allReports);

        let resolvedCollection: Report[] = [];
        if (resResolved.status === "fulfilled" && resResolved.value.ok) {
          try {
            const payload = await resResolved.value.json();
            const array = extractArray(payload);
            resolvedCollection = array.map((item) => transformReport(item, "Resolved"));
          } catch (error) {
            console.error("Error parsing resolved reports payload:", error);
          }
        }

        if (!resolvedCollection.length) {
          resolvedCollection = allReports.filter((report) => report.status === "Resolved");
        }

        setResolvedReports(resolvedCollection);

        setStats({
          reported: allReports.filter((report) => report.status === "Reported").length,
          processing: allReports.filter((report) => report.status === "Processing").length,
          resolved: resolvedCollection.length,
        });
      } catch (error) {
        console.error("Error fetching reports:", error);
      } finally {
        setLoading(false);
      }
    };

    fetchReports();
  }, []);

  useEffect(() => {
    if (mapRef.current) return;
    const map = L.map("map").setView([14.8292, 120.2828], 13);
    mapRef.current = map;
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/">OpenStreetMap</a>',
    }).addTo(map);
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    map.eachLayer((layer) => {
      if (layer instanceof L.Marker) {
        map.removeLayer(layer);
      }
    });

    const activeReports = reports.filter((r) => !isAwaitingApproval(r.status));
    const activeResolved = resolvedReports.filter((r) => !isAwaitingApproval(r.status));

    let reportsToShow: Report[] = [];
    if (filterStatus === "Resolved") {
      reportsToShow = activeResolved;
    } else if (filterStatus === "All") {
      const nonResolved = activeReports.filter((r) => r.status !== "Resolved");
      reportsToShow = [...nonResolved];
    } else {
      reportsToShow = activeReports.filter((report) => report.status === filterStatus);
    }

    reportsToShow.forEach((report: Report) => {
      if (isAwaitingApproval(report.status)) return;
      if (report.latitude != null && report.longitude != null) {
        const lat = parseFloat(String(report.latitude));
        const lng = parseFloat(String(report.longitude));
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

        const marker = L.marker([lat, lng], { icon: getIconByStatus(report.status) }).addTo(map);

        const userName = report.user ? `${report.user.fName ?? ""} ${report.user.lName ?? ""}`.trim() || "Anonymous" : "Anonymous";
        const userPic = report.user?.profilePicture?.url || defaultProfilePic;
        const allImages = (report.images && report.images.length > 0)
          ? report.images
          : report.image
            ? [report.image]
            : [];
        const imageCount = allImages.length;

        marker.bindPopup(`
          <div style="text-align: center; min-width: 200px;">
            <img src="${userPic}" alt="${userName}" style="width: 40px; height: 40px; border-radius: 50%; object-fit: cover; margin-bottom: 8px;" />
            <br>
            <b>${report.title}</b><br>
            <b>Reported by:</b> ${userName}<br>
            <b>Status:</b> ${report.status}<br>
            <b>Location:</b> ${report.location}<br>
            ${imageCount > 0 ? `<b>Images:</b> ${imageCount}` : ''}
          </div>
        `);
      }
    });
  }, [reports, resolvedReports, filterStatus]);

  const handleFilterClick = (status: StatusFilter) => {
    setFilterStatus((prevStatus) => (prevStatus === status ? "All" : status));
  };

  return (
    <div className={styles.adminMapRoot}>
      <AdminNavbar active="map" />

      <main className={styles.adminMapMain}>
        <div className={styles.reportsPage}>
          <div className={styles.mainContainer}>
            <section className={styles.contentCard}>
              <div className={styles.statsAndMap}>
                <div
                  className={`${styles.reportsStats} ${styles.floatingStats}`}
                  role="region"
                  aria-label="Reports stats"
                >
                  <div
                    className={`${styles.statCard} ${styles.statCardReported} ${filterStatus === "Reported" ? styles.activeCard : ""}`}
                    onClick={() => handleFilterClick("Reported")}
                  >
                    <h3>Reported</h3>
                    <h1>{loading ? "..." : stats.reported}</h1>
                  </div>

                  <div
                    className={`${styles.statCard} ${styles.statCardProcessing} ${filterStatus === "Processing" ? styles.activeCard : ""}`}
                    onClick={() => handleFilterClick("Processing")}
                  >
                    <h3>Processing</h3>
                    <h1>{loading ? "..." : stats.processing}</h1>
                  </div>

                  <div
                    className={`${styles.statCard} ${styles.statCardResolved} ${filterStatus === "Resolved" ? styles.activeCard : ""}`}
                    onClick={() => handleFilterClick("Resolved")}
                  >
                    <h3>Resolved</h3>
                    <h1>{loading ? "..." : stats.resolved}</h1>
                  </div>
                </div>

                <div id="map" className={`${styles.map} ${styles.mapFull}`} />
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}