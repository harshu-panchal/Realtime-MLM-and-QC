import React, { useState, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import Card from '@shared/components/ui/Card';
import Badge from '@shared/components/ui/Badge';
import {
    HiOutlineBuildingOffice2,
    HiOutlineMagnifyingGlass,
    HiOutlineFunnel,
    HiOutlineCheckCircle,
    HiOutlineXCircle,
    HiOutlineEye,
    HiOutlineEnvelope,
    HiOutlinePhone,
    HiOutlineDocumentText,
    HiOutlineMapPin,
    HiOutlineCalendarDays,
    HiOutlineClock,
    HiOutlineXMark,
    HiOutlineArrowPath,
    HiOutlineArrowTopRightOnSquare,
    HiOutlineNoSymbol,
    HiOutlineTrash,
    HiOutlineExclamationTriangle
} from 'react-icons/hi2';
import { cn } from '@/lib/utils';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'sonner';
import { adminApi } from '../services/adminApi';

const PendingSellers = () => {
    const navigate = useNavigate();
    const [pendingSellers, setPendingSellers] = useState([]);
    const [summaryStats, setSummaryStats] = useState({
        totalApplications: 0,
        receivedToday: 0,
        missingInfo: 0,
        avgReviewTimeHours: 24
    });
    const [searchTerm, setSearchTerm] = useState('');
    const [isLoading, setIsLoading] = useState(true);
    const [isReviewModalOpen, setIsReviewModalOpen] = useState(false);
    const [viewingSeller, setViewingSeller] = useState(null);
    const [isProcessing, setIsProcessing] = useState(false);
    const [commissionInput, setCommissionInput] = useState('');
    const [dailySubscriptionInput, setDailySubscriptionInput] = useState('');

    const openReviewModal = (seller) => {
        setViewingSeller(seller);
        setCommissionInput(seller?.commissionValue != null ? String(seller.commissionValue) : '');
        setDailySubscriptionInput(seller?.dailySubscriptionFee != null ? String(seller.dailySubscriptionFee) : '0');
        setIsReviewModalOpen(true);
    };

    const commissionNumber = parseFloat(commissionInput);
    const isCommissionValid =
        commissionInput !== '' && Number.isFinite(commissionNumber) && commissionNumber >= 0 && commissionNumber <= 100;

    const fetchPendingSellers = async () => {
        setIsLoading(true);
        try {
            const response = await adminApi.getPendingSellers({ q: searchTerm || undefined });
            const payload = response.data.result || {};
            const items = Array.isArray(payload.items) ? payload.items : [];
            setPendingSellers(items);
            setSummaryStats({
                totalApplications: payload.stats?.totalApplications ?? items.length,
                receivedToday: payload.stats?.receivedToday ?? 0,
                missingInfo: payload.stats?.missingInfo ?? items.filter((s) => (s.documents || []).length < 3).length,
                avgReviewTimeHours: payload.stats?.avgReviewTimeHours ?? 24
            });
        } catch (error) {
            console.error('Failed to fetch pending sellers', error);
            toast.error(error.response?.data?.message || 'Failed to load seller applications');
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        fetchPendingSellers();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const stats = useMemo(() => ({
        total: summaryStats.totalApplications,
        today: summaryStats.receivedToday,
        urgent: summaryStats.missingInfo
    }), [summaryStats]);

    const filteredSellers = useMemo(() => {
        return pendingSellers.filter(s =>
            String(s.shopName || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
            String(s.ownerName || '').toLowerCase().includes(searchTerm.toLowerCase())
        );
    }, [pendingSellers, searchTerm]);

    const reviewDocuments = useMemo(() => {
        if (!viewingSeller) {
            return [];
        }

        if (Array.isArray(viewingSeller.documentFiles) && viewingSeller.documentFiles.length) {
            return viewingSeller.documentFiles;
        }

        return (viewingSeller.documents || []).map((label, index) => ({
            key: `legacy-${index}`,
            label,
            url: '',
            fileName: label,
            isViewable: false,
            fileType: 'unknown'
        }));
    }, [viewingSeller]);

    const handleApprove = async (id, commissionValue) => {
        if (!Number.isFinite(commissionValue) || commissionValue < 0 || commissionValue > 100) {
            toast.error('Enter a commission rate between 0 and 100 before approving');
            return;
        }
        const dailySubscriptionFee = Math.max(0, parseFloat(dailySubscriptionInput) || 0);
        setIsProcessing(true);
        try {
            await adminApi.approveSeller(id, { commissionValue, dailySubscriptionFee });
            setIsReviewModalOpen(false);
            setViewingSeller(null);
            setCommissionInput('');
            setDailySubscriptionInput('');
            toast.success('Seller approved successfully');
            await fetchPendingSellers();
        } catch (error) {
            console.error('Failed to approve seller', error);
            toast.error(error.response?.data?.message || 'Failed to approve seller');
        } finally {
            setIsProcessing(false);
        }
    };

    const handleReject = async (id) => {
        if (window.confirm('Are you sure you want to reject this application?')) {
            setIsProcessing(true);
            try {
                const reason = window.prompt('Optional rejection reason (leave blank if not needed):') || '';
                await adminApi.rejectSeller(id, { reason });
                setIsReviewModalOpen(false);
                setViewingSeller(null);
                toast.success('Seller application rejected');
                await fetchPendingSellers();
            } catch (error) {
                console.error('Failed to reject seller', error);
                toast.error(error.response?.data?.message || 'Failed to reject seller');
            } finally {
                setIsProcessing(false);
            }
        }
    };

    const handleSuspend = async (seller) => {
        const confirmSuspend = window.confirm(`Are you sure you want to SUSPEND seller "${seller.shopName || seller.ownerName}"? This will deactivate the seller from the platform.`);
        if (!confirmSuspend) return;

        setIsProcessing(true);
        try {
            const reason = window.prompt('Enter reason for suspension (optional):', 'Suspended by admin') || 'Suspended by admin';
            await adminApi.suspendSeller(seller.id, { reason });
            if (viewingSeller?.id === seller.id) {
                setIsReviewModalOpen(false);
                setViewingSeller(null);
            }
            toast.success(`Seller "${seller.shopName || seller.ownerName}" suspended successfully`);
            await fetchPendingSellers();
        } catch (error) {
            console.error('Failed to suspend seller', error);
            toast.error(error.response?.data?.message || 'Failed to suspend seller');
        } finally {
            setIsProcessing(false);
        }
    };

    const [deleteModalData, setDeleteModalData] = useState(null);

    const confirmDeleteSeller = async () => {
        if (!deleteModalData) return;
        setIsProcessing(true);
        try {
            await adminApi.deleteSeller(deleteModalData.id);
            toast.success(`Seller "${deleteModalData.shopName || deleteModalData.ownerName}" permanently deleted from database`);
            setDeleteModalData(null);
            if (viewingSeller?.id === deleteModalData.id) {
                setIsReviewModalOpen(false);
                setViewingSeller(null);
            }
            await fetchPendingSellers();
        } catch (error) {
            console.error('Failed to delete seller', error);
            toast.error(error.response?.data?.message || 'Failed to delete seller');
        } finally {
            setIsProcessing(false);
        }
    };

    return (
        <div className="ds-section-spacing animate-in fade-in slide-in-from-bottom-2 duration-700 pb-16">
            {/* Page Header */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                    <h1 className="ds-h1 flex items-center gap-2">
                        Pending Approvals
                        <Badge variant="warning" className="admin-tiny px-1.5 py-0 font-bold animate-pulse">Action Required</Badge>
                    </h1>
                    <p className="ds-description mt-0.5">Check new seller applications before they can start selling.</p>
                </div>
                <div className="flex items-center gap-2 bg-amber-50 px-4 py-2 rounded-xl ring-1 ring-amber-100">
                    <HiOutlineClock className="h-4 w-4 text-amber-600" />
                    <span className="text-[10px] font-bold text-amber-700 uppercase tracking-widest">Avg Review Time: {summaryStats.avgReviewTimeHours}h</span>
                </div>
            </div>

            {/* Quick Stats */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {[
                    { label: 'Total Applications', val: stats.total, icon: HiOutlineDocumentText, color: 'text-brand-600', bg: 'bg-brand-50' },
                    { label: 'Received Today', val: stats.today, icon: HiOutlineCalendarDays, color: 'text-brand-600', bg: 'bg-brand-50' },
                    { label: 'Missing Info', val: stats.urgent, icon: HiOutlineXCircle, color: 'text-rose-600', bg: 'bg-rose-50' }
                ].map((stat, i) => (
                    <Card key={i} className="border-none shadow-sm ring-1 ring-slate-100 p-5">
                        <div className="flex items-center justify-between">
                            <div>
                                <p className="ds-label">{stat.label}</p>
                                <h4 className="ds-stat-medium mt-1">{stat.val}</h4>
                            </div>
                            <div className={cn("h-12 w-12 rounded-2xl flex items-center justify-center shadow-inner", stat.bg, stat.color)}>
                                <stat.icon className="h-6 w-6" />
                            </div>
                        </div>
                    </Card>
                ))}
            </div>

            {/* Content Area */}
            <Card className="border-none shadow-xl ring-1 ring-slate-100 overflow-hidden rounded-xl">
                <div className="p-6 border-b border-slate-50 flex flex-col md:flex-row gap-4 items-center justify-between bg-white">
                    <div className="relative flex-1 w-full max-w-md">
                        <HiOutlineMagnifyingGlass className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                        <input
                            type="text"
                            placeholder="Search by shop name or owner..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border-none rounded-xl text-xs font-semibold outline-none focus:ring-2 focus:ring-primary/10"
                        />
                    </div>
                    <button className="flex items-center gap-2 px-4 py-2.5 bg-white ring-1 ring-slate-200 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-50 transition-all">
                        <HiOutlineFunnel className="h-4 w-4" />
                        <span>Filter by Date</span>
                    </button>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                        <thead>
                            <tr className="bg-slate-50/50 border-b border-slate-100">
                                <th className="ds-table-header-cell px-6">Applicant Store</th>
                                <th className="ds-table-header-cell px-6">Documentation</th>
                                <th className="ds-table-header-cell px-6">Applied On</th>
                                <th className="ds-table-header-cell px-6 !text-right">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                            {isLoading ? (
                                <tr>
                                    <td colSpan={4} className="px-6 py-20 text-center">
                                        <div className="flex flex-col items-center justify-center gap-3">
                                            <HiOutlineArrowPath className="h-8 w-8 text-slate-300 animate-spin" />
                                            <p className="text-slate-500 font-bold text-sm">Loading seller applications...</p>
                                        </div>
                                    </td>
                                </tr>
                            ) : filteredSellers.length > 0 ? filteredSellers.map((s) => (
                                <tr key={s.id} className="hover:bg-slate-50/30 transition-colors group">
                                    <td className="px-6 py-5 align-middle">
                                        <div
                                            className="flex items-center gap-4 cursor-pointer group/name"
                                            onClick={() => navigate(`/admin/sellers/active/${s.id}`)}
                                        >
                                            <div className="h-10 w-10 rounded-xl overflow-hidden bg-slate-100 ring-2 ring-slate-100 group-hover:ring-primary/20 transition-all">
                                                <div className="h-full w-full flex items-center justify-center bg-slate-100 text-slate-400">
                                                    <HiOutlineBuildingOffice2 className="h-5 w-5" />
                                                </div>
                                            </div>
                                            <div>
                                                <p className="text-sm font-bold text-slate-900 group-hover/name:text-primary transition-colors">{s.shopName}</p>
                                                <p className="text-[10px] font-bold text-slate-400">{s.ownerName}</p>
                                            </div>
                                        </div>
                                    </td>
                                    <td className="px-6 py-5 align-middle">
                                        <div className="flex flex-wrap gap-1.5 items-center">
                                            {(s.documents || []).map((doc, idx) => (
                                                <span key={idx} className="px-2 py-0.5 bg-brand-50 text-brand-600 text-[8px] font-bold rounded-full ring-1 ring-brand-100 uppercase">{doc}</span>
                                            ))}
                                        </div>
                                    </td>
                                    <td className="px-6 py-5 align-middle">
                                        <div className="flex flex-col justify-center">
                                            <span className="text-xs font-bold text-slate-700">{s.applicationDate}</span>
                                            <span className="text-[9px] font-medium text-slate-400">Received {s.receivedAt || 'Recently'}</span>
                                        </div>
                                    </td>
                                    <td className="px-6 py-5 text-right align-middle">
                                        <div className="flex items-center justify-end gap-3 h-full">
                                            {s.documents && s.documents.length > 0 && (
                                                <button
                                                    onClick={() => openReviewModal(s)}
                                                    className="h-8 w-8 flex items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 hover:bg-emerald-600 hover:text-white transition-all ring-1 ring-emerald-100"
                                                    title="Approve (set commission first)"
                                                >
                                                    <HiOutlineCheckCircle className="h-5 w-5" />
                                                </button>
                                            )}
                                            <button
                                                onClick={() => handleReject(s.id)}
                                                className="h-8 w-8 flex items-center justify-center rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-600 hover:text-white transition-all ring-1 ring-rose-100"
                                                title="Quick Reject"
                                            >
                                                <HiOutlineXCircle className="h-5 w-5" />
                                            </button>
                                            <button
                                                onClick={() => handleSuspend(s)}
                                                className="h-8 w-8 flex items-center justify-center rounded-lg bg-amber-50 text-amber-600 hover:bg-amber-600 hover:text-white transition-all ring-1 ring-amber-100"
                                                title="Suspend Seller"
                                            >
                                                <HiOutlineNoSymbol className="h-5 w-5" />
                                            </button>
                                            <button
                                                onClick={() => setDeleteModalData(s)}
                                                className="h-8 w-8 flex items-center justify-center rounded-lg bg-red-50 text-red-600 hover:bg-red-600 hover:text-white transition-all ring-1 ring-red-100"
                                                title="Delete Seller"
                                            >
                                                <HiOutlineTrash className="h-5 w-5" />
                                            </button>
                                            <div className="w-[1px] h-4 bg-slate-200 mx-1" />
                                            <button
                                                onClick={() => openReviewModal(s)}
                                                className="h-9 px-4 bg-black text-primary-foreground rounded-xl text-[10px] font-bold hover:bg-brand-700 transition-all shadow-md shadow-brand-100 hover:-translate-y-0.5 flex items-center gap-2"
                                            >
                                                <HiOutlineEye className="h-4 w-4" />
                                                REVIEW
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            )) : (
                                <tr>
                                    <td colSpan={4} className="px-6 py-20 text-center">
                                        <div className="flex flex-col items-center justify-center">
                                            <div className="h-16 w-16 bg-slate-50 rounded-full flex items-center justify-center mb-4">
                                                <HiOutlineCheckCircle className="h-8 w-8 text-slate-200" />
                                            </div>
                                            <p className="text-slate-500 font-bold text-sm">All caught up! No pending applications.</p>
                                        </div>
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </Card>

            {/* Review Modal */}
            <AnimatePresence>
                {isReviewModalOpen && viewingSeller && (
                    <div className="fixed inset-0 z-[100] overflow-y-auto">
                        <div className="min-h-full flex items-center justify-center p-4 lg:p-4">
                            <motion.div
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                className="fixed inset-0 bg-slate-900/80 backdrop-blur-md"
                                onClick={() => setIsReviewModalOpen(false)}
                            />

                            <motion.div
                                initial={{ opacity: 0, scale: 0.9, y: 30 }}
                                animate={{ opacity: 1, scale: 1, y: 0 }}
                                exit={{ opacity: 0, scale: 0.9, y: 30 }}
                                className="w-full max-w-4xl relative z-10 bg-white rounded-2xl shadow-2xl overflow-hidden"
                            >
                                <div className="grid grid-cols-1 lg:grid-cols-12">
                                    {/* Sidebar Info */}
                                    <div className="lg:col-span-4 bg-slate-50 p-4 border-r border-slate-100">
                                        <div className="flex justify-between items-start mb-8">
                                            <div className="h-20 w-20 rounded-xl bg-white shadow-xl flex items-center justify-center ds-stat-large font-bold text-primary border-4 border-white">
                                                {(viewingSeller.shopName || 'S').charAt(0)}
                                            </div>
                                            <button
                                                onClick={() => setIsReviewModalOpen(false)}
                                                className="lg:hidden p-2 hover:bg-slate-200 rounded-full"
                                            >
                                                <HiOutlineXMark className="h-5 w-5" />
                                            </button>
                                        </div>

                                        <div className="space-y-6">
                                            <div>
                                                <h3 className="ds-h2 leading-tight">{viewingSeller.shopName}</h3>
                                                <p className="text-xs font-bold text-primary mt-1 uppercase tracking-widest">{viewingSeller.category || 'General'} PARTNER</p>
                                                <span className="inline-block mt-1.5 text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full bg-brand-50 text-brand-600 border border-brand-100">
                                                    {viewingSeller.businessType === 'ecommerce' ? 'E-commerce' : 'Quick Commerce'}
                                                </span>
                                            </div>

                                            <div className="space-y-4">
                                                <div className="flex items-center gap-3">
                                                    <HiOutlineBuildingOffice2 className="h-4 w-4 text-slate-400" />
                                                    <span className="text-xs font-bold text-slate-700">{viewingSeller.ownerName}</span>
                                                </div>
                                                <div className="flex items-center gap-3">
                                                    <HiOutlineEnvelope className="h-4 w-4 text-slate-400" />
                                                    <span className="text-xs font-semibold text-slate-500">{viewingSeller.email}</span>
                                                </div>
                                                <div className="flex items-center gap-3">
                                                    <HiOutlinePhone className="h-4 w-4 text-slate-400" />
                                                    <span className="text-xs font-bold text-slate-700">{viewingSeller.phone}</span>
                                                </div>
                                                <div className="flex items-start gap-3">
                                                    <HiOutlineMapPin className="h-4 w-4 text-slate-400 mt-0.5 shrink-0" />
                                                    <div className="text-xs">
                                                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Shop Address</p>
                                                        <p className="font-semibold text-slate-700 leading-relaxed">{viewingSeller.addressDetails?.address || viewingSeller.location || 'Not provided'}</p>
                                                        {(viewingSeller.addressDetails?.locality || viewingSeller.addressDetails?.city || viewingSeller.addressDetails?.state || viewingSeller.addressDetails?.pincode) && (
                                                            <p className="font-medium text-slate-500 mt-1">
                                                                {[
                                                                    viewingSeller.addressDetails?.locality,
                                                                    viewingSeller.addressDetails?.city,
                                                                    viewingSeller.addressDetails?.state,
                                                                ].filter(Boolean).join(', ')}
                                                                {viewingSeller.addressDetails?.pincode ? ` - ${viewingSeller.addressDetails.pincode}` : ''}
                                                            </p>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="pt-6 border-t border-slate-200">
                                                <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-3">Application Memo</h4>
                                                <p className="text-xs font-medium text-slate-600 italic leading-relaxed">
                                                    "{viewingSeller.description}"
                                                </p>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Main Review Section */}
                                    <div className="lg:col-span-8 p-4 lg:p-5 bg-white relative">
                                        <button
                                            onClick={() => setIsReviewModalOpen(false)}
                                            className="hidden lg:block absolute right-8 top-4 p-2 hover:bg-slate-100 rounded-full transition-colors"
                                        >
                                            <HiOutlineXMark className="h-6 w-6 text-slate-300" />
                                        </button>

                                        <div className="ds-section-spacing">
                                            <div>
                                                <div className="flex items-center gap-2 mb-2">
                                                    <HiOutlineDocumentText className="h-5 w-5 text-brand-500" />
                                                    <h4 className="text-sm font-bold text-slate-900">Submitted Verification Documents</h4>
                                                </div>
                                                <p className="text-xs text-slate-400 font-medium">Check each document before final approval.</p>
                                            </div>

                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                {reviewDocuments.length > 0 ? reviewDocuments.map((doc) => (
                                                    <div
                                                        key={doc.key}
                                                        className={`p-4 rounded-2xl border-2 transition-all group ${doc.isViewable
                                                            ? 'border-slate-50 bg-slate-50/50 hover:bg-white hover:border-brand-100'
                                                            : 'border-slate-100 bg-slate-50/70'
                                                            }`}
                                                    >
                                                        <div className="flex items-center justify-between gap-4">
                                                            <div className="flex items-center gap-3 min-w-0">
                                                                <div className="h-10 w-10 rounded-xl bg-white flex items-center justify-center shadow-sm shrink-0 group-hover:scale-110 transition-transform">
                                                                    <HiOutlineDocumentText className="h-5 w-5 text-brand-400" />
                                                                </div>
                                                                <div className="min-w-0">
                                                                    <p className="text-xs font-bold text-slate-700">{doc.label}</p>
                                                                    <p className={`text-[9px] font-bold uppercase tracking-tighter truncate ${doc.isViewable ? 'text-brand-500' : 'text-amber-500'
                                                                        }`}>
                                                                        {doc.isViewable
                                                                            ? doc.fileType === 'pdf'
                                                                                ? 'SECURE PDF'
                                                                                : 'SECURE IMAGE'
                                                                            : 'FILE LINK NOT AVAILABLE'}
                                                                    </p>
                                                                </div>
                                                            </div>

                                                            {doc.isViewable ? (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => window.open(doc.url, '_blank', 'noopener,noreferrer')}
                                                                    className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-900 text-white text-[10px] font-bold uppercase tracking-wider hover:bg-slate-800 transition-colors shrink-0"
                                                                >
                                                                    <HiOutlineArrowTopRightOnSquare className="h-3.5 w-3.5" />
                                                                    <span>View</span>
                                                                </button>
                                                            ) : (
                                                                <div className="h-6 w-6 rounded-full bg-amber-100 flex items-center justify-center text-amber-600 shrink-0">
                                                                    <HiOutlineXMark className="h-3.5 w-3.5" />
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>
                                                )) : (
                                                    <div className="md:col-span-2 rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center">
                                                        <p className="text-sm font-bold text-slate-500">No documents were submitted with this application.</p>
                                                    </div>
                                                )}
                                            </div>

                                            <div className="bg-amber-50 rounded-xl p-6 border border-amber-100/50">
                                                <div className="flex gap-4">
                                                    <div className="h-10 w-10 rounded-full bg-amber-200 flex items-center justify-center shrink-0">
                                                        <HiOutlineCheckCircle className="h-6 w-6 text-amber-700" />
                                                    </div>
                                                    <div>
                                                        <h5 className="text-xs font-bold text-amber-900">Initial Review Passed</h5>
                                                        <p className="text-[10px] text-amber-700/80 font-medium mt-1 leading-relaxed">
                                                            Our system automatically checked all basic identity and shop locations. You need to check documents manually now.
                                                        </p>
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="bg-slate-50 rounded-xl p-6 border border-slate-100 space-y-4">
                                                <div>
                                                    <label className="text-xs font-bold text-slate-900 block mb-1">
                                                        Commission Rate (%)
                                                    </label>
                                                    <p className="text-[10px] text-slate-500 font-medium mb-2">
                                                        Required before approval — this is the % of every sale this seller pays the platform.
                                                    </p>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        max="100"
                                                        step="0.1"
                                                        value={commissionInput}
                                                        onChange={(e) => setCommissionInput(e.target.value)}
                                                        placeholder="e.g. 10"
                                                        className="w-full max-w-[180px] px-3 py-2 rounded-lg border border-slate-200 text-sm font-bold outline-none focus:ring-2 focus:ring-primary/10 focus:border-primary/30 bg-white"
                                                    />
                                                </div>

                                                <div className="pt-3 border-t border-slate-200">
                                                    <label className="text-xs font-bold text-slate-900 block mb-1">
                                                        Seller Daily Subscription Fee (₹)
                                                    </label>
                                                    <p className="text-[10px] text-slate-500 font-medium mb-2">
                                                        Seller-specific daily charge. Applied only on days when seller receives orders (deducted on first order of the day). Set 0 for free.
                                                    </p>
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-sm font-bold text-slate-600">₹</span>
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            step="1"
                                                            value={dailySubscriptionInput}
                                                            onChange={(e) => setDailySubscriptionInput(e.target.value)}
                                                            placeholder="e.g. 20"
                                                            className="w-full max-w-[180px] px-3 py-2 rounded-lg border border-slate-200 text-sm font-bold outline-none focus:ring-2 focus:ring-primary/10 focus:border-primary/30 bg-white"
                                                        />
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Action Bar */}
                                            <div className="flex flex-wrap items-center gap-3 pt-6">
                                                <button
                                                    type="button"
                                                    disabled={isProcessing}
                                                    onClick={() => handleSuspend(viewingSeller)}
                                                    className="px-4 py-3.5 bg-amber-50 hover:bg-amber-100 text-amber-700 rounded-2xl text-[10px] font-bold tracking-widest transition-all uppercase flex items-center gap-1.5 ring-1 ring-amber-200"
                                                >
                                                    <HiOutlineNoSymbol className="h-4 w-4" />
                                                    <span>SUSPEND</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={isProcessing}
                                                    onClick={() => setDeleteModalData(viewingSeller)}
                                                    className="px-4 py-3.5 bg-red-50 hover:bg-red-100 text-red-700 rounded-2xl text-[10px] font-bold tracking-widest transition-all uppercase flex items-center gap-1.5 ring-1 ring-red-200"
                                                >
                                                    <HiOutlineTrash className="h-4 w-4" />
                                                    <span>DELETE</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={isProcessing}
                                                    onClick={() => handleReject(viewingSeller.id)}
                                                    className="flex-1 py-3.5 bg-slate-100 hover:bg-rose-50 hover:text-rose-600 text-slate-600 rounded-2xl text-[10px] font-bold tracking-widest transition-all uppercase"
                                                >
                                                    REJECT
                                                </button>
                                                {reviewDocuments.length > 0 && (
                                                    <button
                                                        type="button"
                                                        disabled={isProcessing || !isCommissionValid}
                                                        onClick={() => handleApprove(viewingSeller.id, commissionNumber)}
                                                        title={!isCommissionValid ? 'Enter a commission rate (0-100) to approve' : undefined}
                                                        className="flex-[2] py-3.5 bg-slate-900 text-white rounded-2xl text-[10px] font-bold tracking-widest shadow-2xl hover:bg-slate-800 transition-all transform active:scale-[0.98] uppercase flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-slate-900 min-w-[150px]"
                                                    >
                                                        {isProcessing ? (
                                                            <>
                                                                <HiOutlineArrowPath className="h-4 w-4 animate-spin" />
                                                                <span>FINALIZING...</span>
                                                            </>
                                                        ) : (
                                                            <>
                                                                <HiOutlineCheckCircle className="h-4 w-4" />
                                                                <span>APPROVE SELLER</span>
                                                            </>
                                                        )}
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </motion.div>
                        </div>
                    </div>
                )}
            </AnimatePresence>

            {/* Delete Confirmation Modal Popup */}
            <AnimatePresence>
                {deleteModalData && (
                    <div className="fixed inset-0 z-[110] overflow-y-auto flex items-center justify-center p-4">
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm"
                            onClick={() => !isProcessing && setDeleteModalData(null)}
                        />
                        <motion.div
                            initial={{ opacity: 0, scale: 0.95, y: 10 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.95, y: 10 }}
                            className="relative z-10 w-full max-w-md bg-white rounded-2xl shadow-2xl p-6 border border-slate-100 overflow-hidden"
                        >
                            <div className="flex items-center gap-4">
                                <div className="h-12 w-12 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center shrink-0">
                                    <HiOutlineExclamationTriangle className="h-6 w-6" />
                                </div>
                                <div>
                                    <h3 className="text-base font-bold text-slate-900">Delete Seller Permanently</h3>
                                    <p className="text-xs text-slate-500 mt-0.5">This action cannot be undone.</p>
                                </div>
                            </div>

                            <div className="mt-4 p-3.5 bg-slate-50 rounded-xl border border-slate-100">
                                <p className="text-xs font-semibold text-slate-700">
                                    Store: <span className="font-bold text-slate-900">{deleteModalData.shopName}</span>
                                </p>
                                <p className="text-xs text-slate-500 mt-1">
                                    Owner: <span className="font-medium text-slate-700">{deleteModalData.ownerName}</span> ({deleteModalData.email || deleteModalData.phone})
                                </p>
                                <p className="text-[11px] text-red-600 font-medium mt-2">
                                    Are you sure you want to delete this seller?
                                </p>
                            </div>

                            <div className="flex items-center justify-end gap-3 mt-6">
                                <button
                                    type="button"
                                    disabled={isProcessing}
                                    onClick={() => setDeleteModalData(null)}
                                    className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="button"
                                    disabled={isProcessing}
                                    onClick={confirmDeleteSeller}
                                    className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold shadow-lg shadow-red-200 transition-all flex items-center gap-2 disabled:opacity-50"
                                >
                                    {isProcessing ? (
                                        <>
                                            <HiOutlineArrowPath className="h-4 w-4 animate-spin" />
                                            <span>Deleting...</span>
                                        </>
                                    ) : (
                                        <>
                                            <HiOutlineTrash className="h-4 w-4" />
                                            <span>Delete</span>
                                        </>
                                    )}
                                </button>
                            </div>
                        </motion.div>
                    </div>
                )}
            </AnimatePresence>
        </div>
    );
};

export default PendingSellers;
