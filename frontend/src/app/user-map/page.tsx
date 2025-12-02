"use client";
import { useState, useEffect, useRef } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import Head from "next/head";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import styles from "./user-map.module.css";
import Image from "next/image";
import Link from "next/link";
import { toast } from "react-toastify";
import { useRouter, useSearchParams, usePathname } from "next/navigation";

interface UserProfile {
  _id?: string;
  id?: string;
  fName?: string;
  lName?: string;
  email?: string;
  barangay?: string;
  municipality?: string;
  contact?: string;
  profilePicture?: {
    url?: string;
    public_id?: string;
  };
}

interface Report {
  _id: string;
  user?: {
    fName: string;
    lName: string;
    profilePicture?: {
      url?: string;
      public_id?: string;
    };
  };
  title: string;
  description: string;
  status: string;
  location: string;
  category: string;
  isUrgent?: boolean;
  images?: string[];
  image?: string;
  latitude?: string | number;
  longitude?: string | number;
  geoTagged?: boolean;
  geoTaggedAt?: string;
}

export default function UserMapPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [modalOpen, setModalOpen] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [showProfileBanner, setShowProfileBanner] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const feedMapRef = useRef<L.Map | null>(null);
  const modalMapRef = useRef<L.Map | null>(null);
  const modalMarkerRef = useRef<L.Marker | null>(null);

  const defaultProfilePic = "https://cdn-icons-png.flaticon.com/512/149/149071.png";
  const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";

  // Custom pin icon by status
  const getIconByStatus = (status?: string) => {
    const s = (status || "").toLowerCase();
    let iconUrl = "/images/pin_reported.png"; // default to reported-style
    if (s.includes("resolve")) {
      iconUrl = "/images/pin_resolved.png";
    } else if (s.includes("progress") || s.includes("process")) {
      // in-progress or processing
      iconUrl = "/images/pin_inprogress.png";
    } else if (s.includes("pending") || s.includes("report")) {
      iconUrl = "/images/pin_reported.png";
    }
    return L.icon({
      iconUrl,
      // Slightly wider, slightly shorter
      iconSize: [36, 44],
      iconAnchor: [18, 44], // bottom-center tip
      popupAnchor: [0, -40],
    });
  };

  // Neutral base pin (used for modal selection marker)
  const basePin = L.icon({
    iconUrl: "/images/pin.png",
    iconSize: [36, 44],
    iconAnchor: [18, 44],
    popupAnchor: [0, -40],
  });

  const [reportForm, setReportForm] = useState({
    title: "",
    description: "",
    category: "",
    isUrgent: false,
    images: [] as File[],
    address: "",
    latitude: "",
    longitude: "",
  });

  const [imagePreviews, setImagePreviews] = useState<string[]>([]);
  const [previewIndex, setPreviewIndex] = useState(0);

  const [reports, setReports] = useState<Report[]>([]);

  const buildBannerStorageKey = (profile?: UserProfile | null) => {
    if (!profile) return null;
    const identifier = profile._id || profile.id || profile.email;
    return identifier ? `profileBannerDismissed:${identifier}` : null;
  };

  const handleDismissProfileBanner = () => {
    if (typeof window !== "undefined") {
      const key = buildBannerStorageKey(userProfile);
      if (key) {
        localStorage.setItem(key, "true");
      }
    }
    setShowProfileBanner(false);
  };

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) {
      router.push('/login');
    }
  }, [router]);

  // Fetch current user profile
  useEffect(() => {
    const fetchUserProfile = async () => {
      try {
        const token = localStorage.getItem("token");
        const res = await fetch(`${API}/users/me`, {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        });
        if (res.ok) {
          const data = await res.json();
          console.log("User profile loaded:", data);
          console.log("Profile picture URL:", data.profilePicture?.url);

          const normalizedProfile: UserProfile = {
            ...data,
            _id: data._id || data.id,
            id: data.id,
          };

          setUserProfile(normalizedProfile);

          const isIncomplete =
            !normalizedProfile.barangay ||
            !normalizedProfile.municipality ||
            !normalizedProfile.contact;

          const dismissalKey = buildBannerStorageKey(normalizedProfile);

          if (!isIncomplete) {
            setShowProfileBanner(false);
            if (typeof window !== "undefined" && dismissalKey) {
              localStorage.removeItem(dismissalKey);
            }
          } else {
            if (typeof window !== "undefined" && dismissalKey) {
              const dismissed = localStorage.getItem(dismissalKey) === "true";
              setShowProfileBanner(!dismissed);
            } else {
              setShowProfileBanner(true);
            }
          }
        }
      } catch (err) {
        console.error("Failed to fetch user profile", err);
      }
    };
    fetchUserProfile();
  }, [API]);

  // Fetch reports
  useEffect(() => {
    const fetchReports = async () => {
      try {
        const res = await fetch(`${API}/reports`);
        if (res.ok) {
          const data = await res.json();
          console.log("Reports loaded:", data);
          // Filter out reports that are awaiting approval so they don't appear in the public map
          const visibleReports = (data || []).filter((r: any) => {
            const status = (r?.status || "").toString();
            return !/approval/i.test(status);
          });
          setReports(visibleReports);
        }
      } catch (err) {
        console.error("Failed to fetch reports", err);
      }
    };
    fetchReports();
  }, [API]);

  useEffect(() => {
    if (feedMapRef.current) return;

    // Wait for DOM to be ready
    const mapElement = document.getElementById("map");
    if (!mapElement) {
      console.warn('Map element not found in DOM yet');
      return;
    }

    try {
      const feedMap = L.map("map").setView([14.8292, 120.2828], 13);
      feedMapRef.current = feedMap;

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/">OpenStreetMap</a>',
      }).addTo(feedMap);

      // Ensure map is ready before continuing
      feedMap.whenReady(() => {
        console.log('Feed map is ready');
        setTimeout(() => {
          try { 
            feedMap.invalidateSize(); 
          } catch (e) { 
            console.error('Error invalidating map size:', e);
          }
        }, 200);
      });

      const onResize = () => { 
        try { 
          feedMap.invalidateSize(); 
        } catch (e) {
          console.error('Error on resize:', e);
        } 
      };
      window.addEventListener('resize', onResize);

      return () => {
        window.removeEventListener('resize', onResize);
        try { 
          feedMap.remove(); 
          feedMapRef.current = null;
        } catch (e) {
          console.error('Error removing map:', e);
        }
      };
    } catch (error) {
      console.error('Failed to initialize map:', error);
    }
  }, []);

  useEffect(() => {
    const feedMap = feedMapRef.current;
    if (!feedMap) return;

    // Wait for map to be fully ready
    if (!feedMap.getContainer()) {
      console.warn('Map container not ready yet');
      return;
    }

    // Remove existing markers
    feedMap.eachLayer((layer) => {
      if (layer instanceof L.Marker) {
        feedMap.removeLayer(layer);
      }
    });

    const locationCounts = new Map<string, number>();

    reports.forEach((r) => {
      if (r.latitude && r.longitude) {
        try {
          const lat = parseFloat(String(r.latitude));
          const lng = parseFloat(String(r.longitude));
          
          // Validate coordinates before rendering
          if (isNaN(lat) || isNaN(lng)) {
            console.warn(`Invalid coordinates for report ${r._id}:`, { lat, lng });
            return;
          }

          const key = `${lat.toFixed(5)}:${lng.toFixed(5)}`;
          const occurrence = locationCounts.get(key) ?? 0;
          locationCounts.set(key, occurrence + 1);

          // Offset overlapping markers slightly so repeated coordinates stay visible
          let markerLat = lat;
          let markerLng = lng;
          if (occurrence > 0) {
            const angle = (occurrence * 45 * Math.PI) / 180;
            const radius = 0.0002 * occurrence;
            markerLat = lat + radius * Math.cos(angle);
            markerLng = lng + radius * Math.sin(angle);
          }

          const m = L.marker([markerLat, markerLng], {
            icon: getIconByStatus(r.status),
          }).addTo(feedMap);
          
          const userName = r.user ? `${r.user.fName} ${r.user.lName}` : 'Anonymous';
          const userPic = r.user?.profilePicture?.url || defaultProfilePic;
          
          // Gather all images associated with the report
          const allImages = r.images && r.images.length > 0 ? r.images : r.image ? [r.image] : [];
          const imageCount = allImages.length;
          
          const mapsLink = r.latitude && r.longitude ? `https://www.google.com/maps?q=${lat},${lng}` : null;
          const geoBadge = r.geoTagged
            ? `<span style="display:inline-block;margin-top:6px;padding:4px 8px;font-size:11px;border-radius:6px;background:#3b82f6;color:#fff;"><i class='fa-solid fa-location-dot' style='margin-right:4px;'></i>Geo-tagged</span>`
            : '';
          m.bindPopup(`
            <div style="text-align: center; min-width: 220px;">
              <img src="${userPic}" alt="${userName}" style="width: 40px; height: 40px; border-radius: 50%; object-fit: cover; margin-bottom: 8px;" />
              <br>
              <b>${r.title}</b><br>
              <b>Reported by:</b> ${userName}<br>
              <b>Status:</b> ${r.status}<br>
              <b>Location:</b> ${r.location}<br>
              ${mapsLink ? `<a href="${mapsLink}" target="_blank" rel="noopener" style="display:inline-block;margin-top:4px;font-size:12px;color:#2563eb;text-decoration:underline;">Open in Maps</a>` : ''}
              ${geoBadge}
              ${imageCount > 0 ? `<div style="margin-top:6px;font-size:12px;"><b>Images:</b> ${imageCount}</div>` : ''}
              ${occurrence > 0 ? '<div style="margin-top:8px; font-size:12px; color:#64748b;">Pin offset from exact location to show overlapping reports.</div>' : ''}
            </div>
          `);
        } catch (error) {
          console.error(`Failed to add marker for report ${r._id}:`, error);
        }
      }
    });
  }, [reports, defaultProfilePic]);

  useEffect(() => {
    if (!modalOpen || modalMapRef.current) return;

    // Wait for modal map element
    const modalMapElement = document.getElementById("modal-map");
    if (!modalMapElement) {
      console.warn('Modal map element not found yet');
      return;
    }

    try {
      const modalMap = L.map("modal-map").setView([14.8292, 120.2828], 13);
      modalMapRef.current = modalMap;

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
      }).addTo(modalMap);

      modalMap.on("click", async (e: L.LeafletMouseEvent) => {
        const { lat, lng } = e.latlng;

        if (modalMarkerRef.current) {
          modalMarkerRef.current.setLatLng([lat, lng]);
        } else {
          modalMarkerRef.current = L.marker([lat, lng], {
            icon: basePin,
          }).addTo(modalMap);
        }

        (document.getElementById("latitude") as HTMLInputElement).value =
          lat.toString();
        (document.getElementById("longitude") as HTMLInputElement).value =
          lng.toString();

        const address = await getAddressFromCoords(lat, lng);
        (document.getElementById("address") as HTMLInputElement).value =
          address || `${lat.toFixed(5)}, ${lng.toFixed(5)}`;

        setReportForm((prev) => ({
          ...prev,
          address: address || `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
          latitude: lat.toString(),
          longitude: lng.toString(),
        }));
      });

      // Wait for modal map to be ready
      modalMap.whenReady(() => {
        console.log('Modal map is ready');
        setTimeout(() => {
          try {
            modalMap.invalidateSize();
          } catch (e) {
            console.error('Error invalidating modal map:', e);
          }
        }, 200);
      });
    } catch (error) {
      console.error('Failed to initialize modal map:', error);
    }
  }, [modalOpen]);

  async function getAddressFromCoords(
    lat: number,
    lng: number
  ): Promise<string | null> {
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json`
      );
      const data = await res.json();
      return data.display_name;
    } catch {
      return null;
    }
  }

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);

    if (files.length > 5) {
      toast.error("Maximum 5 images allowed");
      return;
    }

    const invalidFiles = files.filter((file) => file.size > 5 * 1024 * 1024);
    if (invalidFiles.length > 0) {
      toast.error("Each image must be less than 5MB");
      return;
    }

    setReportForm((prev) => ({ ...prev, images: files }));

    const previews = files.map((file) => {
      return new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = (event) => {
          resolve(event.target?.result as string);
        };
        reader.readAsDataURL(file);
      });
    });

    Promise.all(previews).then((resolved) => {
      setImagePreviews(resolved);
      setPreviewIndex(0);
    });
  };

  const handlePreviewNavigation = (direction: "next" | "prev") => {
    if (imagePreviews.length <= 1) return;

    setPreviewIndex((prev) => {
      const total = imagePreviews.length;
      return direction === "next"
        ? (prev + 1) % total
        : (prev - 1 + total) % total;
    });
  };

  const handlePreviewClick = () => {
    const current = imagePreviews[previewIndex];
    if (!current) return;

    if (typeof window !== "undefined") {
      window.open(current, "_blank", "noopener,noreferrer");
    }
  };

  const handleRemovePreview = (index: number) => {
    setReportForm((prev) => ({
      ...prev,
      images: prev.images.filter((_, i) => i !== index),
    }));

    setImagePreviews((prevPreviews) => {
      const nextPreviews = prevPreviews.filter((_, i) => i !== index);

      setPreviewIndex((current) => {
        if (nextPreviews.length === 0) return 0;
        if (index < current) return Math.max(0, current - 1);
        if (index === current) {
          return Math.min(current, nextPreviews.length - 1);
        }
        return current;
      });

      return nextPreviews;
    });
  };

  const validateReportForm = () => {
    if (!reportForm.category) {
      toast.error("Please select a category.");
      return false;
    }

    if (reportForm.images.length === 0) {
      toast.error("Please upload at least one image.");
      return false;
    }

    if (!reportForm.title.trim()) {
      toast.error("Give your report a clear title.");
      return false;
    }

    if (!reportForm.address.trim()) {
      toast.error("Please provide the location of the issue.");
      return false;
    }

    return true;
  };

  const handleReportSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;
    if (!validateReportForm()) return;
    setConfirmSubmitOpen(true);
  };

  const submitReport = async () => {
    if (isSubmitting) return;

    setConfirmSubmitOpen(false);
    setIsSubmitting(true);

    try {
      const formData = new FormData();
      formData.append("title", reportForm.title.trim());
      formData.append("description", reportForm.description);
      formData.append("category", reportForm.category);
      formData.append("isUrgent", String(reportForm.isUrgent));

      reportForm.images.forEach((image) => {
        formData.append("images", image);
      });

      formData.append("location", reportForm.address);
      formData.append("latitude", reportForm.latitude);
      formData.append("longitude", reportForm.longitude);

      const token = localStorage.getItem("token");

      const res = await fetch(`${API}/reports`, {
        method: "POST",
        body: formData,
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (res.ok) {
        const data = await res.json();
        const createdReport = data.report || data;
        toast.success("Report submitted successfully!");

        if (createdReport.latitude) {
          createdReport.latitude = parseFloat(String(createdReport.latitude));
        }
        if (createdReport.longitude) {
          createdReport.longitude = parseFloat(String(createdReport.longitude));
        }

        const statusStr = String(createdReport.status || "");
        if (!/approval/i.test(statusStr)) {
          setReports((prev) => [createdReport, ...prev]);
        } else {
          toast.info("Report submitted and is awaiting approval before appearing in the public feed.");
        }

        setReportForm({
          title: "",
          description: "",
          category: "",
          isUrgent: false,
          images: [],
          address: "",
          latitude: "",
          longitude: "",
        });
        setImagePreviews([]);
        setPreviewIndex(0);
        setModalOpen(false);
      } else {
        const data = await res.json();
        toast.error(data.message || "Failed to submit report");
      }
    } catch (error) {
      toast.error("An error occurred while submitting the report.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancelConfirm = () => {
    if (isSubmitting) return;
    setConfirmSubmitOpen(false);
  };

  // Geolocation: precise user location on demand
  const [geolocating, setGeolocating] = useState(false);
  const getCurrentLocation = () => {
    if (!navigator.geolocation) {
      toast.error("Geolocation not supported by your browser.");
      return;
    }
    setGeolocating(true);
    toast.info("Getting your location...");
    navigator.geolocation.getCurrentPosition(async (pos) => {
      const { latitude, longitude, accuracy } = pos.coords;
      try {
        const address = await getAddressFromCoords(latitude, longitude);
        setReportForm(prev => ({
          ...prev,
          address: address || `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`,
          latitude: latitude.toFixed(6),
          longitude: longitude.toFixed(6)
        }));
        const addrInput = document.getElementById("address") as HTMLInputElement | null;
        const latInput = document.getElementById("latitude") as HTMLInputElement | null;
        const lngInput = document.getElementById("longitude") as HTMLInputElement | null;
        if (addrInput) addrInput.value = address || `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`;
        if (latInput) latInput.value = latitude.toFixed(6);
        if (lngInput) lngInput.value = longitude.toFixed(6);
        if (modalMapRef.current) {
          modalMapRef.current.setView([latitude, longitude], 16);
          if (modalMarkerRef.current) {
            modalMarkerRef.current.setLatLng([latitude, longitude]);
          } else {
            modalMarkerRef.current = L.marker([latitude, longitude], { icon: basePin }).addTo(modalMapRef.current);
          }
        }
        toast.success(`Location detected (±${Math.round(accuracy)}m)`);
      } catch {
        toast.error("Failed to reverse geocode location.");
      } finally {
        setGeolocating(false);
      }
    }, (err) => {
      setGeolocating(false);
      if (err.code === err.PERMISSION_DENIED) toast.error("Location permission denied.");
      else if (err.code === err.TIMEOUT) toast.error("Location request timed out.");
      else toast.error("Unable to get location.");
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  };

  useEffect(() => {
    const tokenFromUrl = searchParams.get('token');
    
    if (tokenFromUrl) {
      localStorage.setItem('token', tokenFromUrl);
      window.history.replaceState({}, '', '/user-map');
    }
  }, [searchParams]);

  useEffect(() => {
    if (!modalOpen) {
      setConfirmSubmitOpen(false);
    }
  }, [modalOpen]);

  const profilePicUrl = userProfile?.profilePicture?.url || defaultProfilePic;
  const totalReports = reports.length;
  const resolvedReports = reports.filter((report) =>
    (report.status || "").toLowerCase().includes("resolve")
  ).length;
  const activeReports = Math.max(totalReports - resolvedReports, 0);
  const geoTaggedReports = reports.filter((report) => report.geoTagged).length;
  const urgentReports = reports.filter((report) => report.isUrgent).length;
  const displayName = (userProfile?.fName || "").split(" ")[0] || "there";
  const locationLabel = userProfile?.municipality ? ` in ${userProfile.municipality}` : "";
  const [panelCollapsed, setPanelCollapsed] = useState(false);

  const handleTogglePanel = () => {
    setPanelCollapsed((prev) => !prev);
  };

  const handleExpandPanel = () => {
    setPanelCollapsed(false);
  };

  const handleCollapsedKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (!panelCollapsed) return;
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      handleExpandPanel();
    }
  };

  return (
    <>
      <Head>
        <title>FixIt PH - Community Reports</title>
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&family=Poppins:wght@300;400;600;700&display=swap"
          rel="stylesheet"
        />
        <link
          rel="stylesheet"
          href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css"
          integrity="sha512-SzlrxWUlpfuzQ+pcUCosxcglQRNAq/DZjVsC0lE40xsADsfeQoEypE+enwcOiGjk/bSuGGKHEyjSoQ1zVisanQ=="
          crossOrigin="anonymous"
          referrerPolicy="no-referrer"
        />
        <script
          src="https://kit.fontawesome.com/830b39c5c0.js"
          crossOrigin="anonymous"
          defer
        ></script>
      </Head>

      {isSubmitting && (
        <div className={styles.fullscreenSpinner} role="status" aria-live="polite">
          <div className={styles.modalSpinnerShell}>
            <div className={styles.modalSpinnerRing}></div>
            <Image
              src="/images/Fix-it_logo_3.png"
              alt="FixIt loading"
              width={64}
              height={64}
              className={styles.modalSpinnerLogo}
              priority
            />
          </div>
          <p className={styles.modalSpinnerLabel}>Submitting report…</p>
        </div>
      )}

      <header className={styles.overlayNav}>
        <nav className={styles.nav}>
          <div className={styles.brand}>
              <Image
              src="/images/Fix-it_logo_3.png"
              alt="Fixit Logo"
              className={styles.logo}
              width={160}
                height={40}
                priority
            />
          </div>

          <button
            className={styles.hamburger}
            onClick={() => setMenuOpen(!menuOpen)}
            aria-label="Toggle menu"
          >
            <i className="fa-solid fa-bars" aria-hidden="true"></i>
          </button>

          <ul
            className={`${styles.navList} ${menuOpen ? styles.open : ""}`}
            onClick={() => setMenuOpen(false)}
          >
            <li>
              <Link className={`${styles.navLink} ${pathname === '/user-map' ? styles.active : ''}`} href="/user-map">
                <i className="fa-solid fa-map-location-dot" aria-hidden="true"></i>
                <span>Map</span>
              </Link>
            </li>
            <li>
              <Link className={`${styles.navLink} ${pathname === '/user-feed' ? styles.active : ''}`} href="/user-feed">
                <i className="fa-solid fa-newspaper" aria-hidden="true"></i>
                <span>Feed</span>
              </Link>
            </li>
            <li>
              <Link className={`${styles.navLink} ${pathname === '/user-myreports' ? styles.active : ''}`} href="/user-myreports">
                <i className="fa-solid fa-flag" aria-hidden="true"></i>
                <span>My Reports</span>
              </Link>
            </li>
            <li>
              <Link
                href="/user-profile"
                className={`${styles.profileLink} ${pathname === '/user-profile' ? styles.activeProfile : ''}`}
              >
                <span className={styles.profileAvatar}>
                  <img
                    src={profilePicUrl}
                    alt="User profile"
                    onError={(event) => {
                      console.error('Failed to load profile picture');
                      (event.target as HTMLImageElement).src = defaultProfilePic;
                    }}
                  />
                </span>
                <span className={styles.profileText}>Profile</span>
                <i className="fa-solid fa-chevron-right" aria-hidden="true"></i>
              </Link>
            </li>
          </ul>
        </nav>

        {/* Profile Completion Banner */}
        {showProfileBanner && (
          <div className={styles.profileBanner}>
            <button
              className={styles.bannerClose}
              onClick={handleDismissProfileBanner}
              aria-label="Dismiss profile reminder"
            >
              <i className="fa-solid fa-xmark" aria-hidden="true"></i>
            </button>
            <div className={styles.bannerContent}>
              <p className={styles.bannerText}>
                Your profile is incomplete. Please update your barangay, municipality, and contact information.
              </p>
              <button
                className={styles.bannerBtn}
                onClick={() => router.push('/user-profile')}
              >
                Complete Profile
              </button>
            </div>
          </div>
        )}
      </header>

      <main className={styles.fullMapWrap}>
        <div className={`${styles.mapOverlay} ${panelCollapsed ? styles.overlayCollapsed : ""}`}>
          <section
            className={`${styles.mapInfoPanel} ${panelCollapsed ? styles.collapsed : ""}`}
            aria-labelledby="mapPanelTitle"
            onClick={panelCollapsed ? handleExpandPanel : undefined}
            onKeyDown={handleCollapsedKeyDown}
            role={panelCollapsed ? "button" : undefined}
            tabIndex={panelCollapsed ? 0 : undefined}
          >
            {!panelCollapsed && (
              <button
                type="button"
                className={styles.mapPanelToggle}
                onClick={handleTogglePanel}
                aria-label="Collapse map overview"
              >
                <i className="fa-solid fa-xmark" aria-hidden="true"></i>
              </button>
            )}
            <div className={styles.mapInfoContent}>
              <div className={styles.mapInfoHeader}>
                <span className={styles.mapInfoKicker}>Hello, {displayName}</span>
                {!panelCollapsed && (
                  <h1 id="mapPanelTitle" className={styles.mapInfoTitle}>
                    Live community map{locationLabel}
                  </h1>
                )}
                {!panelCollapsed && (
                  <p className={styles.mapInfoSubtitle}>
                    Pan across the town to see where issues are emerging and what has already been resolved.
                  </p>
                )}
              </div>
              <div className={styles.mapActions}>
                <button
                  type="button"
                  className={styles.mapPrimaryAction}
                  onClick={(event) => {
                    event.stopPropagation();
                    setModalOpen(true);
                  }}
                >
                  <i className="fa-solid fa-circle-plus" aria-hidden="true"></i>
                  <span>Log a report</span>
                </button>
                <Link
                  className={styles.mapSecondaryAction}
                  href="/user-feed"
                  onClick={(event) => event.stopPropagation()}
                >
                  <i className="fa-solid fa-newspaper" aria-hidden="true"></i>
                  <span>Open the feed</span>
                </Link>
              </div>
            </div>
            {!panelCollapsed && (
              <div className={styles.mapStatGrid}>
                <div className={styles.mapStatCard}>
                  <span className={styles.mapStatValue}>{activeReports}</span>
                  <span className={styles.mapStatLabel}>Active reports</span>
                </div>
                <div className={styles.mapStatCard}>
                  <span className={styles.mapStatValue}>{resolvedReports}</span>
                  <span className={styles.mapStatLabel}>Resolved</span>
                </div>
                <div className={styles.mapStatCard}>
                  <span className={styles.mapStatValue}>{geoTaggedReports}</span>
                  <span className={styles.mapStatLabel}>Geo-tagged</span>
                </div>
                <div className={styles.mapStatCard}>
                  <span className={styles.mapStatValue}>{urgentReports}</span>
                  <span className={styles.mapStatLabel}>Flagged urgent</span>
                </div>
              </div>
            )}
          </section>
        </div>

        <div id="map" className={styles.fullMap} aria-label="Community map"></div>
      </main>

      {modalOpen && (
        <div id="reportModal" className={styles.modal} role="dialog" aria-modal="true">
          <div className={styles.modalContent}>
            <button
              className={styles.close}
              onClick={() => setModalOpen(false)}
              aria-label="Close"
            >
              <i className="fa-solid fa-xmark" aria-hidden="true"></i>
            </button>
            <h2 className={styles.modalTitle}>Add Report</h2>

            <form
              className={styles.formGrid}
              onSubmit={handleReportSubmit}
              aria-busy={isSubmitting}
            >
              <div className={styles.formLeft}>
                <input
                  className={styles.input}
                  type="text"
                  name="title"
                  placeholder="Report Title"
                  value={reportForm.title}
                  onChange={(e) =>
                    setReportForm({ ...reportForm, title: e.target.value })
                  }
                  required
                />
                <textarea
                  className={styles.textarea}
                  name="description"
                  placeholder="Describe the issue..."
                  value={reportForm.description}
                  onChange={(e) =>
                    setReportForm({
                      ...reportForm,
                      description: e.target.value,
                    })
                  }
                  required
                />
                <select
                  className={styles.input}
                  name="category"
                  value={reportForm.category}
                  onChange={(e) =>
                    setReportForm({ ...reportForm, category: e.target.value })
                  }
                  required
                >
                  <option value="" disabled>-- Select a Category --</option>
                  <option value="Infrastructure">Infrastructure</option>
                  <option value="Utilities">Utilities</option>
                  <option value="Sanitation and Waste">Sanitation and Waste</option>
                  <option value="Environment and Public Spaces">Environment and Public Spaces</option>
                  <option value="Community and Safety">Community and Safety</option>
                  <option value="Government / Administrative">Government / Administrative</option>
                  <option value="Others">Others</option>
                </select>
                <label className={styles.inputLabel} htmlFor="imageUpload">
                  Upload Images (Max 5)
                </label>
                <div className={styles.uploadWrapper}>
                  <input
                    className={styles.fileInput}
                    type="file"
                    id="imageUpload"
                    name="images"
                    accept="image/*"
                    multiple // Enable multiple file selection
                    onChange={handleImageChange}
                  />
                  <div className={`${styles.imagePreviewGrid} ${imagePreviews.length ? styles.hasImages : ""}`}>
                    {imagePreviews.length > 0 ? (
                      <div className={styles.previewFrame}>
                        {imagePreviews.length > 1 && (
                          <button
                            type="button"
                            className={`${styles.previewNav} ${styles.previewNavPrev}`}
                            onClick={() => handlePreviewNavigation("prev")}
                            aria-label="Previous image"
                          >
                            ‹
                          </button>
                        )}

                        <div
                          className={styles.previewSlide}
                          role="button"
                          tabIndex={0}
                          onClick={handlePreviewClick}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              handlePreviewClick();
                            }
                          }}
                        >
                          <img
                            src={imagePreviews[previewIndex]}
                            alt={`Preview ${previewIndex + 1}`}
                            className={styles.previewImage}
                          />
                        </div>

                        {imagePreviews.length > 1 && (
                          <>
                            <button
                              type="button"
                              className={`${styles.previewNav} ${styles.previewNavNext}`}
                              onClick={() => handlePreviewNavigation("next")}
                              aria-label="Next image"
                            >
                              ›
                            </button>
                            <span className={styles.previewCounter}>
                              {previewIndex + 1}/{imagePreviews.length}
                            </span>
                          </>
                        )}

                        <button
                          type="button"
                          className={styles.removePreviewBtn}
                          onClick={() => handleRemovePreview(previewIndex)}
                          aria-label="Remove image"
                        >
                          <i className="fa-solid fa-xmark" aria-hidden="true"></i>
                        </button>
                      </div>
                    ) : (
                      <div className={styles.uploadPlaceholder}>
                        <i
                          className="fa-solid fa-cloud-arrow-up"
                          style={{ fontSize: '32px', color: '#94a3b8', marginBottom: '8px' }}
                        ></i>
                        <p>Click to upload images</p>
                        <p style={{ fontSize: '12px', color: '#64748b' }}>Up to 5 images, 5MB each</p>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className={styles.formRight}>
                <label className={styles.inputLabel} htmlFor="address">
                  Location
                </label>
                <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
                  <input
                    className={styles.input}
                    type="text"
                    id="address"
                    name="address"
                    placeholder="Search or click on map"
                    value={reportForm.address}
                    onChange={(e) =>
                      setReportForm({ ...reportForm, address: e.target.value })
                    }
                    required
                    style={{ flex: 1 }}
                  />
                  <button
                    type="button"
                    className={`btn btnSecondary ${styles.geolocateBtn}`}
                    onClick={getCurrentLocation}
                    disabled={geolocating}
                    title="Use my current location"
                    style={{
                      padding: '8px 16px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      whiteSpace: 'nowrap',
                      minWidth: 'fit-content'
                    }}
                  >
                    {geolocating ? (
                      <>
                        <i className="fa-solid fa-spinner fa-spin"></i>
                        <span>Locating...</span>
                      </>
                    ) : (
                      <>
                        <i className="fa-solid fa-location-crosshairs"></i>
                        <span>Use My Location</span>
                      </>
                    )}
                  </button>
                </div>
                <input type="hidden" id="latitude" name="latitude" />
                <input type="hidden" id="longitude" name="longitude" />
                <div id="modal-map" className={styles.modalMap}></div>

                <div className={styles.urgentToggle}>
                  <input
                    type="checkbox"
                    id="isUrgent"
                    name="isUrgent"
                    checked={reportForm.isUrgent}
                    onChange={(e) =>
                      setReportForm({ ...reportForm, isUrgent: e.target.checked })
                    }
                  />
                  <label htmlFor="isUrgent">Mark as Urgent</label>
                </div>
              </div>

              <div className={styles.submitRow}>
                <button
                  type="submit"
                  className={`${styles.submitBtn} btn btnPrimary`}
                  disabled={isSubmitting}
                >
                  Submit Report
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {confirmSubmitOpen && (
        <div
          className={`${styles.modal} ${styles.confirmBackdrop}`}
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirmReportTitle"
          onClick={handleCancelConfirm}
        >
          <div
            className={styles.modalConfirmCard}
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className={styles.confirmClose}
              onClick={handleCancelConfirm}
              aria-label="Cancel submission"
            >
              <i className="fa-solid fa-xmark" aria-hidden="true"></i>
            </button>
            <div className={styles.confirmHeader}>
              <span className={styles.confirmIcon} aria-hidden="true">
                <i className="fa-solid fa-clipboard-check"></i>
              </span>
              <div>
                <h3 id="confirmReportTitle" className={styles.confirmTitle}>Submit this report?</h3>
                <p className={styles.confirmSubtitle}>
                  Double-check the details below. You can always go back to make changes before submitting.
                </p>
              </div>
            </div>
            <ul className={styles.confirmList}>
              <li>
                <span className={styles.confirmLabel}>Title</span>
                <span className={styles.confirmValue}>{reportForm.title || "Not provided"}</span>
              </li>
              <li>
                <span className={styles.confirmLabel}>Category</span>
                <span className={styles.confirmValue}>{reportForm.category || "Not selected"}</span>
              </li>
              <li>
                <span className={styles.confirmLabel}>Location</span>
                <span className={styles.confirmValue}>{reportForm.address || "No location set"}</span>
              </li>
              <li>
                <span className={styles.confirmLabel}>Coordinates</span>
                <span className={styles.confirmValue}>
                  {reportForm.latitude && reportForm.longitude
                    ? `${reportForm.latitude}, ${reportForm.longitude}`
                    : "No pin placed"}
                </span>
              </li>
              <li>
                <span className={styles.confirmLabel}>Attachments</span>
                <span className={styles.confirmValue}>{reportForm.images.length} image{reportForm.images.length === 1 ? "" : "s"}</span>
              </li>
              <li>
                <span className={styles.confirmLabel}>Urgency</span>
                <span className={styles.confirmValue}>{reportForm.isUrgent ? "Marked urgent" : "Standard priority"}</span>
              </li>
            </ul>
            <div className={styles.confirmActions}>
              <button
                type="button"
                className={styles.confirmSecondary}
                onClick={handleCancelConfirm}
                disabled={isSubmitting}
              >
                Review details
              </button>
              <button
                type="button"
                className={styles.confirmPrimary}
                onClick={submitReport}
                disabled={isSubmitting}
              >
                {isSubmitting ? "Submitting…" : "Submit report"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
