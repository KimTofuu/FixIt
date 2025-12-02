"use client";

import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import styles from "./AdminNavbar.module.css";

type AdminSection =
  | "dashboard"
  | "map"
  | "reports"
  | "users"
  | "flag"
  | "summary"
  | "authorities"
  | "profile";

interface NavItem {
  key: AdminSection;
  label: string;
  href: string;
  icon: string;
}

const NAV_ITEMS: NavItem[] = [
  { key: "dashboard", label: "Dashboard", href: "/admin-dashboard", icon: "fa-gauge" },
  { key: "map", label: "Map", href: "/admin-map", icon: "fa-map-location-dot" },
  { key: "summary", label: "Summary", href: "/admin-summary", icon: "fa-chart-pie" },
  { key: "reports", label: "Reports", href: "/admin-reports", icon: "fa-clipboard-list" },
  { key: "flag", label: "Flagged", href: "/admin-flag", icon: "fa-flag" },
  { key: "users", label: "Users", href: "/admin-users", icon: "fa-user-group" },
  { key: "authorities", label: "Authorities", href: "/admin-authorities", icon: "fa-building-shield" },
];

interface AdminNavbarProps {
  active?: AdminSection;
  profilePicUrl?: string;
}

export default function AdminNavbar({ active, profilePicUrl = "/images/sample_avatar.png" }: AdminNavbarProps) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);

  const resolvedActive = useMemo<AdminSection | undefined>(() => {
    if (active) return active;

    if (pathname?.startsWith("/admin-profile")) {
      return "profile";
    }

    const matched = NAV_ITEMS.find((item) => pathname?.startsWith(item.href));
    return matched?.key;
  }, [active, pathname]);

  const profileSrc = profilePicUrl?.trim() ? profilePicUrl : "/images/sample_avatar.png";

  const handleToggle = () => setMenuOpen((open) => !open);
  const handleCloseMenu = () => setMenuOpen(false);

  return (
    <aside className={styles.sidebar} aria-label="Admin navigation">
      <div className={styles.shell}>
        <Link href="/admin-dashboard" className={styles.brand} aria-label="FixIt admin home" onClick={handleCloseMenu}>
          <Image
            src="/images/Fix-it_logo_3.png"
            alt="FixIt logo"
            className={styles.logo}
            width={160}
            height={40}
            priority
          />
        </Link>

        <button
          className={`${styles.hamburger} ${menuOpen ? styles.hamburgerActive : ""}`}
          onClick={handleToggle}
          aria-label={menuOpen ? "Close navigation" : "Open navigation"}
          aria-expanded={menuOpen}
          type="button"
        >
          <i className="fa-solid fa-bars" aria-hidden="true"></i>
        </button>

        <ul className={`${styles.navList} ${menuOpen ? styles.navListOpen : ""}`}>
          {NAV_ITEMS.map((item) => (
            <li key={item.key}>
              <Link
                href={item.href}
                className={`${styles.navLink} ${resolvedActive === item.key ? styles.active : ""}`}
                onClick={handleCloseMenu}
              >
                <i className={`fa-solid ${item.icon}`} aria-hidden="true"></i>
                <span>{item.label}</span>
              </Link>
            </li>
          ))}
        </ul>

        <div className={styles.profileSlot}>
          <Link
            href="/admin-profile"
            className={`${styles.profileLink} ${resolvedActive === "profile" ? styles.activeProfile : ""}`}
            onClick={handleCloseMenu}
          >
            <span className={styles.profileAvatar}>
              <img
                src={profileSrc}
                alt="Admin profile"
                onError={(event) => {
                  event.currentTarget.src = "/images/sample_avatar.png";
                }}
              />
            </span>
            <span className={styles.profileText}>Profile</span>
            <i className="fa-solid fa-chevron-right" aria-hidden="true"></i>
          </Link>
        </div>
      </div>
    </aside>
  );
}
