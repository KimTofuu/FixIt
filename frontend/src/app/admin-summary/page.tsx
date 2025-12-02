"use client";

import { useState, useEffect } from 'react';
import styles from './AdminSummary.module.css';
import { toast } from 'react-toastify';
import AdminLoader from "@/components/AdminLoader";
import AdminNavbar from "@/components/AdminNavbar";
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  Tooltip,
  Legend,
  ArcElement,
  PointElement,
  LineElement,
} from 'chart.js';
import { Bar, Doughnut, Line } from 'react-chartjs-2';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { useRouter } from 'next/navigation';

// Register Chart.js components
ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  Tooltip,
  Legend,
  ArcElement,
  PointElement,
  LineElement
);

interface SummaryCounts {
  total: number;
  awaitingApproval: number;
  pending: number;
  inProgress: number;
  resolved: number;
}

interface SummaryData {
  reportCount: number;
  urgentCount: number;
  categories: string[];
  locations: string[];
  categoryStats: Record<string, number>;
  locationStats: Record<string, number>;
  generatedAt: string;
  note?: string;
  statusBreakdown: SummaryCounts;
}

const asNumber = (value: unknown, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const ensureArray = (payload: unknown): any[] => {
  if (Array.isArray(payload)) return payload;
  if (payload && typeof payload === "object") {
    const maybeData = (payload as Record<string, unknown>).data;
    if (Array.isArray(maybeData)) return maybeData;
  }
  return [];
};

const buildSummaryData = (
  countsPayload: Partial<SummaryCounts> | null | undefined,
  reportsPayload: unknown
): SummaryData => {
  const reports = ensureArray(reportsPayload);

  const fallbackTotal = reports.length;

  const statusBreakdown: SummaryCounts = {
    total: asNumber(countsPayload?.total, fallbackTotal),
    awaitingApproval: asNumber(countsPayload?.awaitingApproval, 0),
    pending: asNumber(countsPayload?.pending, 0),
    inProgress: asNumber(countsPayload?.inProgress, 0),
    resolved: asNumber(countsPayload?.resolved, 0),
  };

  const computedStatuses = reports.reduce<SummaryCounts>((acc, raw) => {
    if (!raw || typeof raw !== "object") return acc;
    const report = raw as Record<string, unknown>;
    const status = typeof report.status === "string" ? report.status.toLowerCase() : "";

    const normalizedStatus = status.replace(/\s+/g, "-");
    switch (normalizedStatus) {
      case "awaiting-approval":
        acc.awaitingApproval += 1;
        break;
      case "pending":
        acc.pending += 1;
        break;
      case "in-progress":
        acc.inProgress += 1;
        break;
      case "resolved":
        acc.resolved += 1;
        break;
      default:
        break;
    }

    acc.total += 1;
    return acc;
  }, {
    total: 0,
    awaitingApproval: 0,
    pending: 0,
    inProgress: 0,
    resolved: 0,
  });

  if (!statusBreakdown.total) {
    statusBreakdown.total = computedStatuses.total;
  }

  (['awaitingApproval', 'pending', 'inProgress', 'resolved'] as Array<keyof SummaryCounts>).forEach((key) => {
    if (!statusBreakdown[key] && computedStatuses[key]) {
      statusBreakdown[key] = computedStatuses[key];
    }
  });

  const categoriesMap = new Map<string, number>();
  const locationsMap = new Map<string, number>();
  let urgentCount = 0;

  reports.forEach((raw) => {
    if (!raw || typeof raw !== "object") return;
    const report = raw as Record<string, unknown>;

    const category = typeof report.category === "string" && report.category.trim().length
      ? report.category.trim()
      : "Uncategorized";
    const location = typeof report.location === "string" && report.location.trim().length
      ? report.location.trim()
      : "Unspecified";

    categoriesMap.set(category, (categoriesMap.get(category) ?? 0) + 1);
    locationsMap.set(location, (locationsMap.get(location) ?? 0) + 1);

    const priority = typeof report.priority === "string" ? report.priority.toLowerCase() : "";
    const isUrgent = priority === "urgent" || report.isUrgent === true;
    if (isUrgent) {
      urgentCount += 1;
    }
  });

  return {
    reportCount: statusBreakdown.total,
    urgentCount,
    categories: Array.from(categoriesMap.keys()),
    locations: Array.from(locationsMap.keys()),
    categoryStats: Object.fromEntries(categoriesMap),
    locationStats: Object.fromEntries(locationsMap),
    generatedAt: new Date().toISOString(),
    statusBreakdown,
  };
};

const formatPercentOfTotal = (count: number, total: number) => {
  if (!total) return "0.0";
  return ((count / total) * 100).toFixed(1);
};

export default function AdminSummaryPage() {
  const router = useRouter();
  const [summaryData, setSummaryData] = useState<SummaryData | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";

  // Navbar state
  
  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) {
      router.push('/login');
    }
  }, [router]);

  useEffect(() => {
    document.title = "FixIt PH - Admin Summary";
  }, []);

  useEffect(() => {
    const fetchSummary = async () => {
      setIsLoading(true);
      setError('');
      
      try {
        const token = localStorage.getItem("token");
        if (!token) {
          setError("Authentication required. Please log in.");
          setIsLoading(false);
          return;
        }

        let summaryPayload: Partial<SummaryCounts> | null = null;
        let summaryWarning: string | null = null;

        try {
          const response = await fetch(`${API}/reports/summarize`, {
            method: 'GET',
            headers: {
              'Authorization': `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
          });

          if (!response.ok) {
            let message = "Failed to generate summary.";
            try {
              const body = await response.json();
              if (body?.message) {
                message = body.message;
              }
            } catch (err) {
              console.warn('Unable to parse summary error payload:', err);
            }

            if (response.status === 401 || response.status === 403) {
              setError(message);
              toast.error(message);
              return;
            }

            summaryWarning = message;
          } else {
            summaryPayload = await response.json();
          }
        } catch (summaryError) {
          console.error('Summary fetch error:', summaryError);
          summaryWarning = 'Unable to contact the summary endpoint.';
        }

        let reportsPayload: unknown = [];
        try {
          const response = await fetch(`${API}/reports`);
          if (response.ok) {
            reportsPayload = await response.json();
          } else {
            console.warn('Reports fetch returned non-200 status:', response.status);
          }
        } catch (reportsError) {
          console.error('Reports fetch error:', reportsError);
        }

        if (!summaryPayload && (!Array.isArray(reportsPayload) || reportsPayload.length === 0)) {
          const message = summaryWarning ?? 'Unable to load analytics data.';
          setError(message);
          toast.error(message);
          return;
        }

        const analytics = buildSummaryData(summaryPayload ?? {}, reportsPayload);
        setSummaryData(analytics);

        if (summaryWarning) {
          toast.warn(`${summaryWarning} Showing computed analytics instead.`);
        }
      } catch (error) {
        console.error("Failed to fetch summary:", error);
        setError("An error occurred while connecting to the server.");
        toast.error("An error occurred while fetching the summary.");
      } finally {
        setIsLoading(false);
      }
    };

    fetchSummary();
  }, [API]);

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleString('en-US', {
      weekday: 'short',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const getTopItems = (stats?: { [key: string]: number }, limit: number = 5) => {
    const entries = stats ? Object.entries(stats) : [];
    return entries
      .sort(([,a], [,b]) => b - a)
      .slice(0, limit);
  };

  // PDF export helper
  const exportToPDF = async () => {
    if (!summaryData) {
      toast.error("No data available to export");
      return;
    }

    setIsExporting(true);
    
    try {
      const doc = new jsPDF();
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      let yPosition = 20;

      // Header section
      doc.setFontSize(20);
      doc.setFont("helvetica", "bold");
      doc.text("FixItPH Community Reports Analysis", pageWidth / 2, yPosition, { align: 'center' });
      
      yPosition += 10;
      doc.setFontSize(12);
      doc.setFont("helvetica", "normal");
      doc.text("Comprehensive Statistical Report", pageWidth / 2, yPosition, { align: 'center' });
      
      yPosition += 15;
      doc.setFontSize(10);
      doc.text(`Generated on: ${formatDate(summaryData.generatedAt)}`, pageWidth / 2, yPosition, { align: 'center' });
      
      yPosition += 20;

      // Executive summary section
      doc.setFontSize(14);
      doc.setFont("helvetica", "bold");
      doc.text("EXECUTIVE SUMMARY", 20, yPosition);
      yPosition += 10;

      // Summary statistics table
      const summaryTableData = [
        ['Total Reports', summaryData.reportCount.toString()],
        ['Urgent Reports', `${summaryData.urgentCount} (${formatPercentOfTotal(summaryData.urgentCount, summaryData.reportCount)}%)`],
        ['Normal Reports', `${summaryData.reportCount - summaryData.urgentCount} (${formatPercentOfTotal(summaryData.reportCount - summaryData.urgentCount, summaryData.reportCount)}%)`],
        ['Categories Identified', summaryData.categories.length.toString()],
        ['Locations Covered', summaryData.locations.length.toString()],
        ['Analysis Period', 'All Time'],
        ['Data Source', 'FixItPH Database']
      ];

      autoTable(doc, {
        startY: yPosition,
        head: [['Metric', 'Value']],
        body: summaryTableData,
        theme: 'grid',
        styles: {
          fontSize: 9,
          cellPadding: 3,
        },
        headStyles: {
          fillColor: [102, 126, 234],
          textColor: 255,
          fontStyle: 'bold'
        },
        alternateRowStyles: {
          fillColor: [248, 250, 252]
        },
        margin: { left: 20, right: 20 }
      });

      yPosition = (doc as any).lastAutoTable.finalY + 20;

      // Check if we need a new page
      if (yPosition > pageHeight - 60) {
        doc.addPage();
        yPosition = 20;
      }

      // Issue categories analysis
      doc.setFontSize(14);
      doc.setFont("helvetica", "bold");
      doc.text("ISSUE CATEGORIES ANALYSIS", 20, yPosition);
      yPosition += 10;

      const categoryTableData = getTopItems(summaryData.categoryStats, 10).map(([category, count], index) => [
        (index + 1).toString(),
        category,
        count.toString(),
        `${formatPercentOfTotal(count, summaryData.reportCount)}%`
      ]);

      autoTable(doc, {
        startY: yPosition,
        head: [['Rank', 'Category', 'Reports', 'Percentage']],
        body: categoryTableData,
        theme: 'grid',
        styles: {
          fontSize: 9,
          cellPadding: 3,
        },
        headStyles: {
          fillColor: [118, 75, 162],
          textColor: 255,
          fontStyle: 'bold'
        },
        alternateRowStyles: {
          fillColor: [248, 250, 252]
        },
        columnStyles: {
          0: { halign: 'center', cellWidth: 20 },
          1: { cellWidth: 80 },
          2: { halign: 'center', cellWidth: 30 },
          3: { halign: 'center', cellWidth: 35 }
        },
        margin: { left: 20, right: 20 }
      });

      yPosition = (doc as any).lastAutoTable.finalY + 20;

      // Check if we need a new page
      if (yPosition > pageHeight - 60) {
        doc.addPage();
        yPosition = 20;
      }

      // Geographic distribution analysis
      doc.setFontSize(14);
      doc.setFont("helvetica", "bold");
      doc.text("GEOGRAPHIC DISTRIBUTION ANALYSIS", 20, yPosition);
      yPosition += 10;

      const locationTableData = getTopItems(summaryData.locationStats, 10).map(([location, count], index) => [
        (index + 1).toString(),
        location,
        count.toString(),
        `${formatPercentOfTotal(count, summaryData.reportCount)}%`
      ]);

      autoTable(doc, {
        startY: yPosition,
        head: [['Rank', 'Location', 'Reports', 'Percentage']],
        body: locationTableData,
        theme: 'grid',
        styles: {
          fontSize: 9,
          cellPadding: 3,
        },
        headStyles: {
          fillColor: [16, 185, 129],
          textColor: 255,
          fontStyle: 'bold'
        },
        alternateRowStyles: {
          fillColor: [248, 250, 252]
        },
        columnStyles: {
          0: { halign: 'center', cellWidth: 20 },
          1: { cellWidth: 80 },
          2: { halign: 'center', cellWidth: 30 },
          3: { halign: 'center', cellWidth: 35 }
        },
        margin: { left: 20, right: 20 }
      });

      yPosition = (doc as any).lastAutoTable.finalY + 20;

      // Check if we need a new page
      if (yPosition > pageHeight - 80) {
        doc.addPage();
        yPosition = 20;
      }

      // Key insights and recommendations
      doc.setFontSize(14);
      doc.setFont("helvetica", "bold");
      doc.text("KEY INSIGHTS & RECOMMENDATIONS", 20, yPosition);
      yPosition += 15;

      doc.setFontSize(10);
      doc.setFont("helvetica", "normal");

      const topCategory = getTopItems(summaryData.categoryStats, 1)[0];
      const topLocation = getTopItems(summaryData.locationStats, 1)[0];
      const urgencyRate = formatPercentOfTotal(summaryData.urgentCount, summaryData.reportCount);

      const insights = [
        `Primary Concern: ${topCategory ? topCategory[0] : 'N/A'} represents the most significant community issue with ${topCategory ? topCategory[1] : 0} reports.`,
        `Geographic Hotspot: ${topLocation ? topLocation[0] : 'N/A'} shows the highest reporting activity with ${topLocation ? topLocation[1] : 0} reports.`,
        `Urgency Level: ${urgencyRate}% of all reports are marked as urgent, requiring immediate attention.`,
        `Community Engagement: ${summaryData.reportCount > 100 ? 'High' : summaryData.reportCount > 50 ? 'Moderate' : 'Growing'} level of community participation in reporting issues.`,
        `Issue Diversity: Reports span across ${Object.keys(summaryData.categoryStats).length} different categories, indicating varied community concerns.`
      ];

      insights.forEach((insight, index) => {
        const lines = doc.splitTextToSize(`- ${insight}`, pageWidth - 40);
        doc.text(lines, 25, yPosition);
        yPosition += lines.length * 5 + 3;
      });

      yPosition += 10;

      // Recommendations
      doc.setFontSize(12);
      doc.setFont("helvetica", "bold");
      doc.text("Strategic Recommendations:", 20, yPosition);
      yPosition += 8;

      doc.setFontSize(10);
      doc.setFont("helvetica", "normal");

      const recommendations = [
        `Prioritize addressing ${topCategory ? topCategory[0] : 'primary'} issues to maximize community impact.`,
        `Deploy additional resources to ${topLocation ? topLocation[0] : 'high-activity areas'} for targeted intervention.`,
        `Develop prevention programs for the top 3 issue categories to reduce recurring problems.`,
        `Implement rapid response protocols for the ${summaryData.urgentCount} urgent reports requiring immediate attention.`,
        `Establish community liaison programs in high-activity locations to improve response coordination.`
      ];

      recommendations.forEach((rec, index) => {
        const lines = doc.splitTextToSize(`${index + 1}. ${rec}`, pageWidth - 40);
        doc.text(lines, 25, yPosition);
        yPosition += lines.length * 5 + 3;
      });

      // Footer
      doc.setFontSize(8);
      doc.setFont("helvetica", "italic");
      doc.text("This report contains confidential information. Distribution should be limited to authorized personnel only.", pageWidth / 2, pageHeight - 20, { align: 'center' });
      doc.text(`Report generated by FixItPH Analytics System | Page 1 of ${doc.getNumberOfPages()}`, pageWidth / 2, pageHeight - 10, { align: 'center' });

      // Finalize file
      const fileName = `FixItPH_Reports_Analysis_${new Date().toISOString().split('T')[0]}.pdf`;
      doc.save(fileName);
      
      toast.success("PDF exported successfully!");
      
    } catch (error) {
      console.error("PDF export error:", error);
      toast.error("Failed to export PDF. Please try again.");
    } finally {
      setIsExporting(false);
    }
  };

  // Chart configurations (keeping existing code...)
  const getCategoryChartData = () => {
    if (!summaryData) return null;
    
    const topCategories = getTopItems(summaryData.categoryStats, 6);
    
    return {
      labels: topCategories.map(([category]) => category),
      datasets: [
        {
          label: 'Number of Reports',
          data: topCategories.map(([, count]) => count),
          backgroundColor: [
            '#667eea',
            '#764ba2',
            '#f093fb',
            '#f5576c',
            '#4facfe',
            '#43e97b'
          ],
          borderColor: [
            '#5a67d8',
            '#6b46c1',
            '#ec4899',
            '#ef4444',
            '#3b82f6',
            '#10b981'
          ],
          borderWidth: 2,
          borderRadius: 8,
        },
      ],
    };
  };

  const getLocationChartData = () => {
    if (!summaryData) return null;
    
    const topLocations = getTopItems(summaryData.locationStats, 5);
    
    return {
      labels: topLocations.map(([location]) => location.length > 15 ? location.substring(0, 15) + '...' : location),
      datasets: [
        {
          label: 'Reports by Location',
          data: topLocations.map(([, count]) => count),
          backgroundColor: 'rgba(102, 126, 234, 0.8)',
          borderColor: '#667eea',
          borderWidth: 2,
          borderRadius: 6,
        },
      ],
    };
  };

  const getUrgencyChartData = () => {
    if (!summaryData) return null;
    
    const urgentCount = summaryData.urgentCount;
    const normalCount = summaryData.reportCount - urgentCount;
    
    return {
      labels: ['Urgent Reports', 'Normal Reports'],
      datasets: [
        {
          data: [urgentCount, normalCount],
          backgroundColor: [
            '#ef4444',
            '#10b981'
          ],
          borderColor: [
            '#dc2626',
            '#059669'
          ],
          borderWidth: 3,
        },
      ],
    };
  };

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        position: 'top' as const,
        labels: {
          padding: 20,
          font: {
            size: 12,
            weight: '500'
          }
        }
      },
      tooltip: {
        backgroundColor: 'rgba(0, 0, 0, 0.8)',
        titleColor: '#fff',
        bodyColor: '#fff',
        borderColor: '#667eea',
        borderWidth: 1,
        cornerRadius: 8,
      }
    },
    scales: {
      y: {
        beginAtZero: true,
        grid: {
          color: 'rgba(0, 0, 0, 0.1)',
        },
        ticks: {
          font: {
            size: 11
          }
        }
      },
      x: {
        grid: {
          display: false,
        },
        ticks: {
          font: {
            size: 11
          }
        }
      }
    }
  };

  const doughnutOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        position: 'bottom' as const,
        labels: {
          padding: 20,
          font: {
            size: 12,
            weight: '500'
          }
        }
      },
      tooltip: {
        backgroundColor: 'rgba(0, 0, 0, 0.8)',
        titleColor: '#fff',
        bodyColor: '#fff',
        borderColor: '#667eea',
        borderWidth: 1,
        cornerRadius: 8,
      }
    },
    cutout: '60%',
  };

  const topCategoryEntry = summaryData ? getTopItems(summaryData.categoryStats, 1)[0] : undefined;
  const topLocationEntry = summaryData ? getTopItems(summaryData.locationStats, 1)[0] : undefined;
  const urgentRate = summaryData ? formatPercentOfTotal(summaryData.urgentCount, summaryData.reportCount) : "0.0";
  const resolvedRate = summaryData ? formatPercentOfTotal(summaryData.statusBreakdown.resolved, summaryData.reportCount) : "0.0";

  const statusTiles = summaryData ? [
    {
      key: 'awaitingApproval',
      label: 'Awaiting Approval',
      value: summaryData.statusBreakdown.awaitingApproval,
      percent: formatPercentOfTotal(summaryData.statusBreakdown.awaitingApproval, summaryData.reportCount),
      icon: 'fa-hourglass-half',
    },
    {
      key: 'pending',
      label: 'Pending',
      value: summaryData.statusBreakdown.pending,
      percent: formatPercentOfTotal(summaryData.statusBreakdown.pending, summaryData.reportCount),
      icon: 'fa-circle-notch',
    },
    {
      key: 'inProgress',
      label: 'In Progress',
      value: summaryData.statusBreakdown.inProgress,
      percent: formatPercentOfTotal(summaryData.statusBreakdown.inProgress, summaryData.reportCount),
      icon: 'fa-screwdriver-wrench',
    },
    {
      key: 'resolved',
      label: 'Resolved',
      value: summaryData.statusBreakdown.resolved,
      percent: resolvedRate,
      icon: 'fa-circle-check',
    },
  ] : [];

  return (
    <div className={styles.adminSummaryRoot}>
      <AdminNavbar active="summary" />

      <main className={styles.mainContent}>
        <div className={styles.headerTitle}>
          <h1>Reports Analytics Dashboard</h1>
          {/* Export button */}
          {summaryData && (
            <div className={styles.exportSection}>
              <button 
                onClick={exportToPDF}
                disabled={isExporting}
                className={styles.exportButton}
              >
                {isExporting ? (
                  <>
                    <i className="fa-solid fa-spinner fa-spin"></i>
                    Generating PDF...
                  </>
                ) : (
                  <>
                    <i className="fa-solid fa-file-pdf"></i>
                    Export to PDF
                  </>
                )}
              </button>
            </div>
          )}
        </div>

        {isLoading ? (
          <div className={styles.summaryCard}>
            <AdminLoader message="Loading analytics data..." className={styles.summaryLoader} />
          </div>
        ) : error ? (
          <div className={styles.summaryCard}>
            <div className={styles.errorMessage}>
              <i className="fa-solid fa-exclamation-triangle"></i>
              <p>{error}</p>
            </div>
          </div>
        ) : summaryData && (
          <div className={styles.summaryContainer}>
            {/* Statistics Cards */}
            <section className={styles.statsCardRow} aria-label="Summary metrics">
              <article className={`${styles.metricCard} ${styles.total}`}>
                <div className={styles.metricCardTop}>
                  <span className={styles.metricIcon} aria-hidden="true">
                    <i className="fa-solid fa-layer-group"></i>
                  </span>
                  <div className={styles.metricHeader}>
                    <h4>Total Reports</h4>
                    <span className={styles.metricSub}>All submitted cases</span>
                  </div>
                </div>
                <div className={styles.metricValueRow}>
                  <span className={styles.metricValue}>{summaryData.reportCount}</span>
                  <span className={styles.metricMeta}>{resolvedRate}% resolved</span>
                </div>
              </article>

              <article className={`${styles.metricCard} ${styles.urgent}`}>
                <div className={styles.metricCardTop}>
                  <span className={styles.metricIcon} aria-hidden="true">
                    <i className="fa-solid fa-bolt"></i>
                  </span>
                  <div className={styles.metricHeader}>
                    <h4>Urgent Issues</h4>
                    <span className={styles.metricSub}>Flagged for priority</span>
                  </div>
                </div>
                <div className={styles.metricValueRow}>
                  <span className={styles.metricValue}>{summaryData.urgentCount}</span>
                  <span className={styles.metricMeta}>{urgentRate}% of total</span>
                </div>
              </article>

              <article className={`${styles.metricCard} ${styles.categories}`}>
                <div className={styles.metricCardTop}>
                  <span className={styles.metricIcon} aria-hidden="true">
                    <i className="fa-solid fa-diagram-project"></i>
                  </span>
                  <div className={styles.metricHeader}>
                    <h4>Categories</h4>
                    <span className={styles.metricSub}>Distinct issue types</span>
                  </div>
                </div>
                <div className={styles.metricValueRow}>
                  <span className={styles.metricValue}>{summaryData.categories.length}</span>
                  <span className={styles.metricMeta}>
                    Top: {topCategoryEntry ? topCategoryEntry[0] : 'N/A'}
                  </span>
                </div>
              </article>

              <article className={`${styles.metricCard} ${styles.locations}`}>
                <div className={styles.metricCardTop}>
                  <span className={styles.metricIcon} aria-hidden="true">
                    <i className="fa-solid fa-location-dot"></i>
                  </span>
                  <div className={styles.metricHeader}>
                    <h4>Locations</h4>
                    <span className={styles.metricSub}>Active communities</span>
                  </div>
                </div>
                <div className={styles.metricValueRow}>
                  <span className={styles.metricValue}>{summaryData.locations.length}</span>
                  <span className={styles.metricMeta}>
                    Top: {topLocationEntry ? topLocationEntry[0] : 'N/A'}
                  </span>
                </div>
              </article>
            </section>

            {statusTiles.length > 0 && (
              <div className={styles.statusGrid} aria-label="Report status breakdown">
                {statusTiles.map((tile) => (
                  <div key={tile.key} className={styles.statusCard}>
                    <div className={styles.statusHeader}>
                      <span className={styles.statusIcon} aria-hidden="true">
                        <i className={`fa-solid ${tile.icon}`}></i>
                      </span>
                      <span className={styles.statusLabel}>{tile.label}</span>
                    </div>
                    <div className={styles.statusValueRow}>
                      <span className={styles.statusValue}>{tile.value}</span>
                      <span className={styles.statusPercent}>{tile.percent}%</span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Charts Grid */}
            <div className={styles.chartsGrid}>
              {/* Categories Bar Chart */}
              <div className={styles.chartCard}>
                <div className={styles.chartHeader}>
                  <h4>
                    <i className="fa-solid fa-chart-bar"></i>
                    Issue Categories Distribution
                  </h4>
                </div>
                <div className={styles.chartContainer}>
                  {getCategoryChartData() && (
                    <Bar data={getCategoryChartData()!}/>
                  )}
                </div>
              </div>

              {/* Urgency Doughnut Chart */}
              <div className={styles.chartCard}>
                <div className={styles.chartHeader}>
                  <h4>
                    <i className="fa-solid fa-chart-pie"></i>
                    Urgency Breakdown
                  </h4>
                </div>
                <div className={styles.chartContainer}>
                  {getUrgencyChartData() && (
                    <Doughnut data={getUrgencyChartData()!} />
                  )}
                </div>
              </div>

              {/* Locations Horizontal Bar Chart */}
              <div className={styles.chartCardWide}>
                <div className={styles.chartHeader}>
                  <h4>
                    <i className="fa-solid fa-map"></i>
                    Top Reported Locations
                  </h4>
                </div>
                <div className={styles.chartContainer}>
                  {getLocationChartData() && (
                    <Bar 
                      data={getLocationChartData()!} 
                      options={{
                        responsive: true,
                        maintainAspectRatio: false,
                        indexAxis: 'y' as const,
                        plugins: {
                          legend: {
                            position: 'top' as const,
                            labels: {
                              padding: 20,
                              font: {
                                size: 12,
                              }
                            }
                          },
                          tooltip: {
                            backgroundColor: 'rgba(0, 0, 0, 0.8)',
                            titleColor: '#fff',
                            bodyColor: '#fff',
                            borderColor: '#667eea',
                            borderWidth: 1,
                            cornerRadius: 8,
                          }
                        },
                        scales: {
                          x: {
                            beginAtZero: true,
                            grid: {
                              color: 'rgba(0, 0, 0, 0.1)',
                            },
                            ticks: {
                              font: {
                                size: 11
                              }
                            }
                          },
                          y: {
                            grid: {
                              display: false,
                            },
                            ticks: {
                              font: {
                                size: 11
                              }
                            }
                          }
                        }
                      }} 
                    />
                  )}
                </div>
              </div>
            </div>

            {/* Data Tables */}
            <div className={styles.tablesGrid}>
              {/* Categories Analysis */}
              <div className={styles.analysisSection}>
                <div className={styles.sectionHeader}>
                  <h4>
                    <i className="fa-solid fa-list"></i>
                    Categories Details
                  </h4>
                </div>
                <div className={styles.sectionContent}>
                  <div className={styles.dataList}>
                    {getTopItems(summaryData.categoryStats).map(([category, count], index) => (
                      <div key={index} className={styles.dataItem}>
                        <span className={styles.dataItemName}>
                          <span className={styles.rankNumber}>{index + 1}.</span>
                          {category}
                        </span>
                        <div className={styles.dataItemStats}>
                          <span className={styles.dataItemCount}>{count}</span>
                          <span className={styles.dataItemPercentage}>
                            {`${formatPercentOfTotal(count, summaryData.reportCount)}%`}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Locations Analysis */}
              <div className={styles.analysisSection}>
                <div className={styles.sectionHeader}>
                  <h4>
                    <i className="fa-solid fa-location-dot"></i>
                    Locations Details
                  </h4>
                </div>
                <div className={styles.sectionContent}>
                  <div className={styles.dataList}>
                    {getTopItems(summaryData.locationStats).map(([location, count], index) => (
                      <div key={index} className={styles.dataItem}>
                        <span className={styles.dataItemName}>
                          <span className={styles.rankNumber}>{index + 1}.</span>
                          {location}
                        </span>
                        <div className={styles.dataItemStats}>
                          <span className={styles.dataItemCount}>{count}</span>
                          <span className={styles.dataItemPercentage}>
                            {`${formatPercentOfTotal(count, summaryData.reportCount)}%`}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Summary Metadata */}
            <div className={styles.metadataCard}>
              <div className={styles.metadataContent}>
                <div className={styles.metadataItem}>
                  <i className="fa-solid fa-clock"></i>
                  <span>Last Updated: {formatDate(summaryData.generatedAt)}</span>
                </div>
                <div className={styles.metadataItem}>
                  <i className="fa-solid fa-database"></i>
                  <span>Data Source: FixItPH Database</span>
                </div>
                <div className={styles.metadataItem}>
                  <i className="fa-solid fa-chart-line"></i>
                  <span>Analytics: Real-time Processing</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}