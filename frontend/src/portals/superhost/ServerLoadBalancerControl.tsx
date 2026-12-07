import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Cpu,
  Database,
  Download,
  HardDrive,
  Layers,
  Minus,
  PauseCircle,
  PlayCircle,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  Save,
  Server,
  ShieldAlert,
  Trash2,
  Wifi,
  Zap,
} from 'lucide-react';
import { apiRequest, downloadProtectedFile } from '../../services/api';
import { PortalLayout } from '../../layouts/PortalLayout';
import { superHostNav } from './SuperHostDashboard';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Modal,
  PageLoader,
  StatCard,
} from '../../components/ui/Primitives';
import { useToast } from '../../hooks/useToast';

interface UpstreamNode {
  id: string;
  label: string;
  host: string;
  port: number;
  weight: number;
  maxFails: number;
  failTimeoutSec: number;
  enabled: boolean;
  draining: boolean;
}

interface ProbedNode extends UpstreamNode {
  isCurrentInstance: boolean;
  probe: {
    status: 'healthy' | 'draining' | 'disabled' | 'unreachable';
    httpStatus?: number;
    latencyMs?: number;
    ready?: boolean;
    error?: string;
    checkedAt: string;
  };
}

interface ServerLbConfig {
  loadBalancer: {
    algorithm: 'least_conn' | 'round_robin' | 'ip_hash';
    keepaliveConnections: number;
    proxyConnectTimeoutSec: number;
    proxySendTimeoutSec: number;
    proxyReadTimeoutSec: number;
    clientMaxBodySizeMb: number;
    proxyNextUpstream: boolean;
  };
  trafficControl: {
    maintenanceMode: boolean;
    maintenanceMessage: string;
    pauseNewExamStarts: boolean;
    apiRateLimitPerMin: number;
    authRateLimitPer15Min: number;
    autosaveRateLimitPerMin: number;
    identityCacheTtlSec: number;
  };
  nodes: UpstreamNode[];
  updatedAt: string;
}

interface OverviewResponse {
  runtime: {
    instanceId: string;
    nodeEnv: string;
    port: number;
    pid: number;
    hostname: string;
    platform: string;
    arch: string;
    nodeVersion: string;
    cpuCount: number;
    loadAvg: number[];
    uptimeSeconds: number;
    startedAt: string;
    memory: {
      rssMb: number;
      heapUsedMb: number;
      heapTotalMb: number;
      systemTotalMb: number;
      systemFreeMb: number;
    };
    requests: {
      inflight: number;
      total: number;
      rpm: number;
      avgLatencyMs: number;
      p95LatencyMs: number;
      status2xx: number;
      status4xx: number;
      status5xx: number;
    };
  };
  services: {
    supabase: {
      configured: boolean;
      connected: boolean;
      latencyMs: number | null;
      error?: string;
    };
    redis: {
      connected: boolean;
      latencyMs: number | null;
      mode: string;
      url: string;
    };
    razorpay: {
      configured: boolean;
      mode: string;
    };
    codeSandbox: {
      timeoutMs: number;
      maxOutputBytes: number;
    };
  };
  queueStats: {
    queued: number;
    processing: number;
    completed: number;
    failed: number;
    inProgressExams: number;
    expiredPendingAutoSubmit: number;
  };
  recentJobs: Array<{
    id: string;
    job_type: string;
    queue_name: string;
    status: string;
    attempts: number;
    error_message?: string | null;
    created_at: string;
  }>;
  recentInfraLogs: Array<{
    id: string;
    action: string;
    resource_id?: string | null;
    details?: Record<string, unknown>;
    created_at: string;
  }>;
  config: ServerLbConfig;
  nodesWithStatus: ProbedNode[];
  generatedNginxConfig: string;
}

function formatDuration(totalSec: number): string {
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m ${secs}s`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

function StepperNumberField({
  label,
  value,
  min,
  max,
  step = 1,
  suffix,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (next: number) => void;
}) {
  const clamp = (val: number) => Math.max(min, Math.min(max, val));
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label className="block text-xs font-semibold text-slate-700">
          {label}
          {suffix ? <span className="text-slate-400 font-normal"> ({suffix})</span> : null}
        </label>
        <span className="text-[11px] font-medium text-slate-400">
          {min}–{max}
        </span>
      </div>
      <div className="flex items-center rounded-xl border border-slate-300 bg-white overflow-hidden">
        <button
          type="button"
          onClick={() => onChange(clamp(value - step))}
          disabled={value <= min}
          title={`Decrease ${label}`}
          aria-label={`Decrease ${label}`}
          className="px-2.5 py-2 text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed border-r border-slate-200 cursor-pointer"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <input
          type="number"
          min={min}
          max={max}
          value={value}
          onChange={(e) => onChange(clamp(Number(e.target.value) || min))}
          onWheel={(e) => {
            e.preventDefault();
            const dir = e.deltaY < 0 ? 1 : -1;
            onChange(clamp(value + dir * step));
          }}
          className="w-full px-2.5 py-2 text-sm text-center font-medium focus:outline-none"
        />
        <button
          type="button"
          onClick={() => onChange(clamp(value + step))}
          disabled={value >= max}
          title={`Increase ${label}`}
          aria-label={`Increase ${label}`}
          className="px-2.5 py-2 text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed border-l border-slate-200 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(clamp(Number(e.target.value)))}
        aria-label={`${label} slider`}
        className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-violet-700"
      />
    </div>
  );
}

export default function ServerLoadBalancerControl() {
  const { pushToast } = useToast();
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);

  const [lbForm, setLbForm] = useState<ServerLbConfig['loadBalancer'] | null>(null);
  const [trafficForm, setTrafficForm] = useState<ServerLbConfig['trafficControl'] | null>(null);

  const [addNodeOpen, setAddNodeOpen] = useState(false);
  const [newNode, setNewNode] = useState<UpstreamNode>({
    id: 'api-4',
    label: 'Replica API Node 4',
    host: 'api-4',
    port: 4000,
    weight: 1,
    maxFails: 3,
    failTimeoutSec: 15,
    enabled: true,
    draining: false,
  });

  const [removeTarget, setRemoveTarget] = useState<ProbedNode | null>(null);
  const [shutdownConfirmOpen, setShutdownConfirmOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [poolScaleSlider, setPoolScaleSlider] = useState<number>(1);

  const syncFormState = useCallback((overview: OverviewResponse) => {
    setLbForm(overview.config.loadBalancer);
    setTrafficForm(overview.config.trafficControl);
  }, []);

  const fetchOverview = useCallback(
    async (silent = false) => {
      if (!silent) setRefreshing(true);
      try {
        const res = await apiRequest<OverviewResponse>('/infrastructure/overview');
        setData(res);
        setPoolScaleSlider(res.nodesWithStatus.filter((n) => n.enabled).length || 1);
        setLbForm((prev) => prev ?? res.config.loadBalancer);
        setTrafficForm((prev) => prev ?? res.config.trafficControl);
      } catch (err) {
        if (!silent) pushToast('error', (err as Error).message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [pushToast]
  );

  useEffect(() => {
    void fetchOverview(false);
  }, [fetchOverview]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => {
      void fetchOverview(true);
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, fetchOverview]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lbForm || !trafficForm) return;
    setSaving(true);
    try {
      await apiRequest('/infrastructure/config', {
        method: 'PATCH',
        body: JSON.stringify({
          loadBalancer: lbForm,
          trafficControl: trafficForm,
        }),
      });
      pushToast('success', 'Server & load balancer configuration applied');
      const fresh = await apiRequest<OverviewResponse>('/infrastructure/overview');
      setData(fresh);
      syncFormState(fresh);
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleNodeAction = async (
    node: ProbedNode,
    action: 'drain' | 'undrain' | 'enable' | 'disable' | 'probe'
  ) => {
    setActionBusy(`${node.id}:${action}`);
    try {
      await apiRequest(`/infrastructure/nodes/${encodeURIComponent(node.id)}/action`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      pushToast(
        'success',
        action === 'probe'
          ? `Probed ${node.id} successfully`
          : `Updated ${node.id} (${action})`
      );
      await fetchOverview(true);
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setActionBusy(null);
    }
  };

  const openAddNodeModal = () => {
    const existing = data?.nodesWithStatus ?? [];
    let idx = existing.length + 1;
    while (existing.some((n) => n.id === `api-${idx}`)) {
      idx += 1;
    }
    const usedPorts = new Set(existing.map((n) => n.port));
    let nextPort = (data?.runtime.port ?? 4000) + 1;
    while (usedPorts.has(nextPort)) {
      nextPort += 1;
    }
    const isDev = data?.runtime.nodeEnv !== 'production';
    setNewNode({
      id: `api-${idx}`,
      label: `Replica API Node ${idx}`,
      host: isDev ? '127.0.0.1' : `api-${idx}`,
      port: isDev ? nextPort : 4000,
      weight: 1,
      maxFails: 3,
      failTimeoutSec: 15,
      enabled: true,
      draining: false,
    });
    setAddNodeOpen(true);
  };

  const handleAddNode = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/infrastructure/nodes', {
        method: 'POST',
        body: JSON.stringify(newNode),
      });
      pushToast('success', `Added upstream node ${newNode.id}`);
      setAddNodeOpen(false);
      await fetchOverview(true);
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveNode = async () => {
    if (!removeTarget) return;
    setSaving(true);
    try {
      await apiRequest(`/infrastructure/nodes/${encodeURIComponent(removeTarget.id)}`, {
        method: 'DELETE',
      });
      pushToast('success', `Removed node ${removeTarget.id} from load balancer pool`);
      setRemoveTarget(null);
      await fetchOverview(true);
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleScaleNodes = async (direction: 'increase' | 'decrease') => {
    setActionBusy(`scale:${direction}`);
    try {
      const res = await apiRequest<{ affectedNodeId: string }>(
        '/infrastructure/nodes/scale',
        {
          method: 'POST',
          body: JSON.stringify({ direction }),
        }
      );
      pushToast(
        'success',
        direction === 'increase'
          ? `Scaled up: activated ${res.affectedNodeId}`
          : `Scaled down: removed/disabled ${res.affectedNodeId}`
      );
      await fetchOverview(true);
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setActionBusy(null);
    }
  };

  const handleScaleToCount = async (targetCount: number) => {
    const clamped = Math.max(1, Math.min(12, targetCount));
    setPoolScaleSlider(clamped);
    setActionBusy('scale:target');
    try {
      const res = await apiRequest<{ activeCount: number }>('/infrastructure/nodes/scale', {
        method: 'POST',
        body: JSON.stringify({ targetCount: clamped }),
      });
      pushToast('success', `Active server pool scaled to ${res.activeCount} node(s)`);
      await fetchOverview(true);
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setActionBusy(null);
    }
  };

  const handleAdjustNodeWeight = async (node: ProbedNode, delta: number) => {
    setActionBusy(`weight:${node.id}`);
    try {
      await apiRequest(`/infrastructure/nodes/${encodeURIComponent(node.id)}/weight`, {
        method: 'POST',
        body: JSON.stringify({ delta }),
      });
      pushToast('success', `Updated ${node.id} weight to ${Math.max(1, Math.min(100, node.weight + delta))}`);
      await fetchOverview(true);
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setActionBusy(null);
    }
  };

  const handleFlushCache = async (scope: 'all' | 'identity' | 'ratelimit') => {
    setActionBusy(`flush:${scope}`);
    try {
      const res = await apiRequest<{ clearedKeys: number; redisAvailable: boolean }>(
        '/infrastructure/cache/flush',
        {
          method: 'POST',
          body: JSON.stringify({ scope }),
        }
      );
      pushToast(
        'success',
        res.redisAvailable
          ? `Flushed ${res.clearedKeys} Redis keys (${scope})`
          : 'In-memory server config cache cleared (Redis offline)'
      );
      await fetchOverview(true);
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setActionBusy(null);
    }
  };

  const handleSweepExpired = async () => {
    setActionBusy('sweep');
    try {
      const res = await apiRequest<{ checked: number; finalized: number }>(
        '/infrastructure/jobs/sweep-expired',
        { method: 'POST' }
      );
      pushToast(
        'success',
        `Sweep completed: ${res.finalized} of ${res.checked} expired attempts finalized`
      );
      await fetchOverview(true);
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setActionBusy(null);
    }
  };

  const handleRetryJob = async (jobId: string) => {
    setActionBusy(`retry:${jobId}`);
    try {
      await apiRequest(`/infrastructure/jobs/${encodeURIComponent(jobId)}/retry`, {
        method: 'POST',
      });
      pushToast('success', 'Background job requeued');
      await fetchOverview(true);
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setActionBusy(null);
    }
  };

  const handleServerAction = async (action: 'reload_config' | 'graceful_shutdown') => {
    setActionBusy(`server:${action}`);
    try {
      const res = await apiRequest<{ message?: string }>('/infrastructure/server/action', {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      pushToast(
        'success',
        res.message || 'Runtime configuration reloaded across node caches'
      );
      setShutdownConfirmOpen(false);
      if (action === 'reload_config' || (res as { restarted?: boolean }).restarted) {
        const fresh = await apiRequest<OverviewResponse>('/infrastructure/overview');
        setData(fresh);
        syncFormState(fresh);
      }
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setActionBusy(null);
    }
  };

  const handleCopyNginx = async () => {
    if (!data?.generatedNginxConfig) return;
    try {
      await navigator.clipboard.writeText(data.generatedNginxConfig);
      pushToast('success', 'Nginx load balancer config copied to clipboard');
    } catch {
      pushToast('error', 'Unable to copy to clipboard');
    }
  };

  const enabledNodes = data?.nodesWithStatus.filter((n) => n.enabled) ?? [];
  const healthyNodes = enabledNodes.filter((n) => n.probe.status === 'healthy');

  return (
    <PortalLayout portalTitle="Server & Load Balancer Control" navItems={superHostNav}>
      {loading || !data || !lbForm || !trafficForm ? (
        <PageLoader />
      ) : (
        <div className="space-y-6">
          {/* Top Control Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-[#0F1E3D]">
                Cluster Runtime, Upstream Pool & Traffic Governance
              </h2>
              <p className="text-xs text-slate-500">
                Node {data.runtime.instanceId} • PID {data.runtime.pid} • {data.runtime.nodeVersion} •{' '}
                {data.runtime.hostname} ({data.runtime.platform}/{data.runtime.arch})
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoRefresh}
                  onChange={(e) => setAutoRefresh(e.target.checked)}
                  className="accent-violet-700"
                />
                Auto-refresh (10s)
              </label>
              <Button
                variant="outline"
                size="sm"
                loading={refreshing}
                onClick={() => void fetchOverview(false)}
              >
                <RefreshCw className="w-3.5 h-3.5" /> Probe All
              </Button>
              <Button
                variant="secondary"
                size="sm"
                loading={actionBusy === 'server:reload_config'}
                onClick={() => void handleServerAction('reload_config')}
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reload Config
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={() => setShutdownConfirmOpen(true)}
              >
                <Power className="w-3.5 h-3.5" /> Graceful Restart
              </Button>
            </div>
          </div>

          {/* Active Traffic Alert Banners */}
          {(data.config.trafficControl.maintenanceMode ||
            data.config.trafficControl.pauseNewExamStarts) && (
            <div className="space-y-2">
              {data.config.trafficControl.maintenanceMode && (
                <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-sm">
                  <div className="flex items-center gap-2.5">
                    <ShieldAlert className="w-5 h-5 shrink-0" />
                    <div>
                      <span className="font-semibold">Maintenance Mode Active:</span> Non-Super-Host
                      API traffic is receiving HTTP 503.
                    </div>
                  </div>
                  <Badge tone="red">503 Gate ON</Badge>
                </div>
              )}
              {data.config.trafficControl.pauseNewExamStarts && (
                <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 text-sm">
                  <div className="flex items-center gap-2.5">
                    <PauseCircle className="w-5 h-5 shrink-0" />
                    <div>
                      <span className="font-semibold">New Exam Starts Paused:</span> Load shedding is
                      active; in-progress exams and autosaves remain unaffected.
                    </div>
                  </div>
                  <Badge tone="amber">Load Shedding</Badge>
                </div>
              )}
            </div>
          )}

          {/* Top Telemetry Stat Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-4">
            <StatCard
              label="Active Node Uptime"
              value={formatDuration(data.runtime.uptimeSeconds)}
              subtext={`${data.runtime.instanceId} • Heap ${data.runtime.memory.heapUsedMb}/${data.runtime.memory.heapTotalMb} MB`}
              icon={<Server className="w-5 h-5" />}
              accent="navy"
            />
            <StatCard
              label="API Traffic & Latency"
              value={`${data.runtime.requests.rpm} req/m`}
              subtext={`Avg ${data.runtime.requests.avgLatencyMs}ms • p95 ${data.runtime.requests.p95LatencyMs}ms • ${data.runtime.requests.inflight} inflight`}
              icon={<Activity className="w-5 h-5" />}
              accent="purple"
            />
            <StatCard
              label="Load Balancer Pool"
              value={`${healthyNodes.length}/${enabledNodes.length} Healthy`}
              subtext={`Algo: ${data.config.loadBalancer.algorithm} • Keepalive ${data.config.loadBalancer.keepaliveConnections}`}
              icon={
                healthyNodes.length === enabledNodes.length && enabledNodes.length > 0 ? (
                  <CheckCircle2 className="w-5 h-5" />
                ) : (
                  <AlertTriangle className="w-5 h-5" />
                )
              }
              accent={
                healthyNodes.length === enabledNodes.length && enabledNodes.length > 0
                  ? 'emerald'
                  : 'amber'
              }
            />
            <StatCard
              label="Live Exams & Queue"
              value={`${data.queueStats.inProgressExams} Live`}
              subtext={`${data.queueStats.expiredPendingAutoSubmit} expired • ${data.queueStats.queued} queued / ${data.queueStats.failed} failed`}
              icon={<Layers className="w-5 h-5" />}
              accent={data.queueStats.failed > 0 ? 'rose' : 'emerald'}
            />
          </div>

          {/* Upstream Server Pool */}
          <Card className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2">
                <Server className="w-4 h-4 text-violet-700" />
                <h3 className="font-semibold text-[#0F1E3D]">
                  Nginx Upstream API Pool ({enabledNodes.length} Active / {data.nodesWithStatus.length} Total)
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50">
                  <span className="text-[11px] font-semibold text-slate-500">Scale Pool</span>
                  <input
                    type="range"
                    min={1}
                    max={12}
                    step={1}
                    value={poolScaleSlider}
                    disabled={actionBusy === 'scale:target'}
                    onChange={(e) => setPoolScaleSlider(Number(e.target.value))}
                    onMouseUp={(e) => void handleScaleToCount(Number((e.target as HTMLInputElement).value))}
                    onTouchEnd={(e) => void handleScaleToCount(Number((e.target as HTMLInputElement).value))}
                    onKeyUp={(e) => void handleScaleToCount(Number((e.target as HTMLInputElement).value))}
                    aria-label="Scale active server pool slider"
                    className="w-24 sm:w-32 h-1.5 bg-slate-300 rounded-lg appearance-none cursor-pointer accent-violet-700"
                  />
                  <span className="text-xs font-bold text-violet-700 min-w-[24px] text-right">
                    {poolScaleSlider}x
                  </span>
                </div>
                <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50 p-0.5">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={enabledNodes.length <= 1}
                    loading={actionBusy === 'scale:decrease'}
                    onClick={() => void handleScaleNodes('decrease')}
                    title="Decrease active server nodes by 1"
                  >
                    <Minus className="w-3.5 h-3.5" /> Decrease
                  </Button>
                  <span className="px-2.5 text-xs font-bold text-[#0F1E3D]">
                    {enabledNodes.length} Active
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={actionBusy === 'scale:increase'}
                    onClick={() => void handleScaleNodes('increase')}
                    title="Increase active server nodes by 1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Increase
                  </Button>
                </div>
                <Button size="sm" onClick={openAddNodeModal}>
                  <Plus className="w-4 h-4" /> Add Node
                </Button>
              </div>
            </div>

            <div className="max-h-[380px] overflow-y-auto overflow-x-auto rounded-2xl border border-slate-100">
              <table className="w-full text-sm text-left">
                <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-3.5 py-2.5">Instance</th>
                    <th className="px-3.5 py-2.5">Endpoint</th>
                    <th className="px-3.5 py-2.5">LB Policy</th>
                    <th className="px-3.5 py-2.5">Live Probe</th>
                    <th className="px-3.5 py-2.5">Latency</th>
                    <th className="px-3.5 py-2.5 text-right">Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.nodesWithStatus.map((node) => {
                    const statusTone =
                      node.probe.status === 'healthy'
                        ? 'green'
                        : node.probe.status === 'draining'
                          ? 'amber'
                          : node.probe.status === 'disabled'
                            ? 'slate'
                            : 'red';
                    return (
                      <tr key={node.id} className="hover:bg-slate-50/70">
                        <td className="px-3.5 py-3">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-[#0F1E3D]">{node.id}</span>
                            {node.isCurrentInstance && <Badge tone="purple">Current</Badge>}
                          </div>
                          <p className="text-xs text-slate-500">{node.label}</p>
                        </td>
                        <td className="px-3.5 py-3 font-mono text-xs text-slate-700">
                          {node.host}:{node.port}
                        </td>
                        <td className="px-3.5 py-3 text-xs text-slate-600">
                          <div className="flex items-center gap-1.5">
                            <span className="inline-flex items-center rounded-lg border border-slate-200 bg-white">
                              <button
                                type="button"
                                disabled={node.weight <= 1 || actionBusy === `weight:${node.id}`}
                                onClick={() => void handleAdjustNodeWeight(node, -1)}
                                title="Decrease node weight"
                                className="px-1.5 py-1 text-slate-600 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <span className="px-2 font-semibold text-[#0F1E3D]">
                                w:{node.weight}
                              </span>
                              <button
                                type="button"
                                disabled={node.weight >= 100 || actionBusy === `weight:${node.id}`}
                                onClick={() => void handleAdjustNodeWeight(node, 1)}
                                title="Increase node weight"
                                className="px-1.5 py-1 text-slate-600 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </span>
                            <span className="text-slate-500">
                              • max_fails {node.maxFails} / {node.failTimeoutSec}s
                            </span>
                          </div>
                        </td>
                        <td className="px-3.5 py-3">
                          <Badge tone={statusTone}>{node.probe.status}</Badge>
                          {node.probe.error && (
                            <p className="text-[11px] text-rose-600 mt-0.5 max-w-[220px] truncate">
                              {node.probe.error}
                            </p>
                          )}
                        </td>
                        <td className="px-3.5 py-3 text-xs font-medium text-slate-700">
                          {typeof node.probe.latencyMs === 'number'
                            ? `${node.probe.latencyMs} ms`
                            : '—'}
                        </td>
                        <td className="px-3.5 py-3">
                          <div className="flex items-center justify-end gap-1.5 flex-wrap">
                            <Button
                              size="sm"
                              variant="outline"
                              loading={actionBusy === `${node.id}:probe`}
                              onClick={() => void handleNodeAction(node, 'probe')}
                            >
                              Probe
                            </Button>
                            {node.draining ? (
                              <Button
                                size="sm"
                                variant="secondary"
                                loading={actionBusy === `${node.id}:undrain`}
                                onClick={() => void handleNodeAction(node, 'undrain')}
                              >
                                <PlayCircle className="w-3.5 h-3.5" /> Undrain
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                loading={actionBusy === `${node.id}:drain`}
                                onClick={() => void handleNodeAction(node, 'drain')}
                              >
                                <PauseCircle className="w-3.5 h-3.5" /> Drain
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="ghost"
                              loading={
                                actionBusy === `${node.id}:${node.enabled ? 'disable' : 'enable'}`
                              }
                              onClick={() =>
                                void handleNodeAction(node, node.enabled ? 'disable' : 'enable')
                              }
                            >
                              {node.enabled ? 'Disable' : 'Enable'}
                            </Button>
                            {data.nodesWithStatus.length > 1 && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setRemoveTarget(node)}
                                title="Remove node"
                              >
                                <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Load Balancer & Traffic Control Configuration Form */}
          <form onSubmit={handleSaveConfig} className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Zap className="w-4 h-4 text-violet-700" />
                <h3 className="font-semibold text-[#0F1E3D]">Load Balancer Policy</h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Routing Algorithm
                  </label>
                  <select
                    value={lbForm.algorithm}
                    onChange={(e) =>
                      setLbForm({
                        ...lbForm,
                        algorithm: e.target.value as ServerLbConfig['loadBalancer']['algorithm'],
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    <option value="least_conn">least_conn (Recommended for exams)</option>
                    <option value="round_robin">round_robin (Equal rotation)</option>
                    <option value="ip_hash">ip_hash (Sticky client IP)</option>
                  </select>
                </div>

                <StepperNumberField
                  label="Upstream Keepalive Pool"
                  value={lbForm.keepaliveConnections}
                  min={16}
                  max={512}
                  step={16}
                  onChange={(keepaliveConnections) =>
                    setLbForm({ ...lbForm, keepaliveConnections })
                  }
                />

                <StepperNumberField
                  label="Connect Timeout"
                  suffix="sec"
                  value={lbForm.proxyConnectTimeoutSec}
                  min={1}
                  max={30}
                  step={1}
                  onChange={(proxyConnectTimeoutSec) =>
                    setLbForm({ ...lbForm, proxyConnectTimeoutSec })
                  }
                />

                <StepperNumberField
                  label="Read Timeout"
                  suffix="sec"
                  value={lbForm.proxyReadTimeoutSec}
                  min={5}
                  max={120}
                  step={5}
                  onChange={(proxyReadTimeoutSec) =>
                    setLbForm({ ...lbForm, proxyReadTimeoutSec })
                  }
                />

                <StepperNumberField
                  label="Send Timeout"
                  suffix="sec"
                  value={lbForm.proxySendTimeoutSec}
                  min={5}
                  max={120}
                  step={5}
                  onChange={(proxySendTimeoutSec) =>
                    setLbForm({ ...lbForm, proxySendTimeoutSec })
                  }
                />

                <StepperNumberField
                  label="Max Upload Payload"
                  suffix="MB"
                  value={lbForm.clientMaxBodySizeMb}
                  min={5}
                  max={200}
                  step={5}
                  onChange={(clientMaxBodySizeMb) =>
                    setLbForm({ ...lbForm, clientMaxBodySizeMb })
                  }
                />
              </div>

              <label className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200 text-sm cursor-pointer">
                <div>
                  <p className="font-medium text-[#0F1E3D]">Automatic Upstream Failover</p>
                  <p className="text-xs text-slate-500">
                    Retry next healthy API node on error, timeout, 502, 503, or 504
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={lbForm.proxyNextUpstream}
                  onChange={(e) => setLbForm({ ...lbForm, proxyNextUpstream: e.target.checked })}
                  className="w-4 h-4 accent-violet-700"
                />
              </label>
            </Card>

            <Card className="p-5 space-y-4">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-violet-700" />
                <h3 className="font-semibold text-[#0F1E3D]">
                  Live Traffic, Rate Limits & Load Shedding
                </h3>
              </div>

              <div className="space-y-2.5">
                <label className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-rose-50/60 border border-rose-200/80 text-sm cursor-pointer">
                  <div>
                    <p className="font-semibold text-rose-900">Maintenance Mode (HTTP 503 Gate)</p>
                    <p className="text-xs text-rose-700">
                      Blocks Admin, Staff, and Student API calls while Super Host remains active
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={trafficForm.maintenanceMode}
                    onChange={(e) =>
                      setTrafficForm({ ...trafficForm, maintenanceMode: e.target.checked })
                    }
                    className="w-4 h-4 accent-rose-600"
                  />
                </label>

                {trafficForm.maintenanceMode && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Maintenance Banner Message
                    </label>
                    <input
                      value={trafficForm.maintenanceMessage}
                      onChange={(e) =>
                        setTrafficForm({ ...trafficForm, maintenanceMessage: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                )}

                <label className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-amber-50/60 border border-amber-200/80 text-sm cursor-pointer">
                  <div>
                    <p className="font-semibold text-amber-900">Pause New Exam Starts</p>
                    <p className="text-xs text-amber-700">
                      Sheds peak load safely; active exam takers & autosave continue uninterrupted
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={trafficForm.pauseNewExamStarts}
                    onChange={(e) =>
                      setTrafficForm({ ...trafficForm, pauseNewExamStarts: e.target.checked })
                    }
                    className="w-4 h-4 accent-amber-600"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <StepperNumberField
                  label="API Limit"
                  suffix="req/min"
                  value={trafficForm.apiRateLimitPerMin}
                  min={30}
                  max={5000}
                  step={50}
                  onChange={(apiRateLimitPerMin) =>
                    setTrafficForm({ ...trafficForm, apiRateLimitPerMin })
                  }
                />
                <StepperNumberField
                  label="Auth Limit"
                  suffix="req/15m"
                  value={trafficForm.authRateLimitPer15Min}
                  min={5}
                  max={500}
                  step={5}
                  onChange={(authRateLimitPer15Min) =>
                    setTrafficForm({ ...trafficForm, authRateLimitPer15Min })
                  }
                />
                <StepperNumberField
                  label="Exam Autosave"
                  suffix="req/min"
                  value={trafficForm.autosaveRateLimitPerMin}
                  min={20}
                  max={2000}
                  step={20}
                  onChange={(autosaveRateLimitPerMin) =>
                    setTrafficForm({ ...trafficForm, autosaveRateLimitPerMin })
                  }
                />
                <StepperNumberField
                  label="Identity Cache TTL"
                  suffix="sec"
                  value={trafficForm.identityCacheTtlSec}
                  min={0}
                  max={300}
                  step={5}
                  onChange={(identityCacheTtlSec) =>
                    setTrafficForm({ ...trafficForm, identityCacheTtlSec })
                  }
                />
              </div>

              <div className="flex items-center justify-end pt-1">
                <Button type="submit" loading={saving}>
                  <Save className="w-4 h-4" /> Save & Apply Live Controls
                </Button>
              </div>
            </Card>
          </form>

          {/* Backing Services, Runtime Hardware & Cache/Queue Operations */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card className="p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-violet-700" />
                <h3 className="font-semibold text-[#0F1E3D]">Backing Services</h3>
              </div>
              <div className="space-y-2.5 text-sm">
                <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50">
                  <div>
                    <p className="font-medium text-slate-800">Supabase PostgreSQL</p>
                    <p className="text-xs text-slate-500">
                      {data.services.supabase.latencyMs !== null
                        ? `Query latency ${data.services.supabase.latencyMs} ms`
                        : 'Not configured'}
                    </p>
                  </div>
                  <Badge tone={data.services.supabase.connected ? 'green' : 'red'}>
                    {data.services.supabase.connected ? 'Connected' : 'Error'}
                  </Badge>
                </div>

                <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50">
                  <div>
                    <p className="font-medium text-slate-800">Redis & BullMQ</p>
                    <p className="text-xs text-slate-500">
                      {data.services.redis.connected
                        ? `Ping ${data.services.redis.latencyMs ?? 0} ms`
                        : 'In-process 30s fallback active'}
                    </p>
                  </div>
                  <Badge tone={data.services.redis.connected ? 'green' : 'amber'}>
                    {data.services.redis.connected ? 'Connected' : 'Fallback'}
                  </Badge>
                </div>

                <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50">
                  <div>
                    <p className="font-medium text-slate-800">Razorpay Gateway</p>
                    <p className="text-xs text-slate-500">Mode: {data.services.razorpay.mode}</p>
                  </div>
                  <Badge tone={data.services.razorpay.configured ? 'green' : 'amber'}>
                    {data.services.razorpay.configured ? 'Configured' : 'Unset'}
                  </Badge>
                </div>

                <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50">
                  <div>
                    <p className="font-medium text-slate-800">Code Sandbox</p>
                    <p className="text-xs text-slate-500">
                      {data.services.codeSandbox.timeoutMs} ms timeout •{' '}
                      {Math.round(data.services.codeSandbox.maxOutputBytes / 1024)} KB output cap
                    </p>
                  </div>
                  <Badge tone="navy">Isolated</Badge>
                </div>
              </div>
            </Card>

            <Card className="p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Cpu className="w-4 h-4 text-violet-700" />
                <h3 className="font-semibold text-[#0F1E3D]">Server Telemetry & Cache</h3>
              </div>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="p-2.5 rounded-xl bg-slate-50">
                  <p className="text-slate-500">Process RSS / Heap</p>
                  <p className="font-bold text-sm text-[#0F1E3D] mt-0.5">
                    {data.runtime.memory.rssMb} MB / {data.runtime.memory.heapUsedMb} MB
                  </p>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50">
                  <p className="text-slate-500">System Free / Total</p>
                  <p className="font-bold text-sm text-[#0F1E3D] mt-0.5">
                    {data.runtime.memory.systemFreeMb} / {data.runtime.memory.systemTotalMb} MB
                  </p>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50">
                  <p className="text-slate-500">CPU Cores & Load</p>
                  <p className="font-bold text-sm text-[#0F1E3D] mt-0.5">
                    {data.runtime.cpuCount} cores ({data.runtime.loadAvg[0]})
                  </p>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50">
                  <p className="text-slate-500">HTTP 2xx / 4xx / 5xx</p>
                  <p className="font-bold text-sm text-[#0F1E3D] mt-0.5">
                    {data.runtime.requests.status2xx} / {data.runtime.requests.status4xx} /{' '}
                    {data.runtime.requests.status5xx}
                  </p>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 space-y-2">
                <p className="text-xs font-semibold text-slate-600">Cache & Rate-Limit Flush</p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    loading={actionBusy === 'flush:identity'}
                    onClick={() => void handleFlushCache('identity')}
                  >
                    Flush Identity
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    loading={actionBusy === 'flush:ratelimit'}
                    onClick={() => void handleFlushCache('ratelimit')}
                  >
                    Reset Rate Limits
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={actionBusy === 'flush:all'}
                    onClick={() => void handleFlushCache('all')}
                  >
                    Flush All Cache
                  </Button>
                </div>
              </div>
            </Card>

            <Card className="p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <HardDrive className="w-4 h-4 text-violet-700" />
                  <h3 className="font-semibold text-[#0F1E3D]">Workers & Exam Sweep</h3>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  loading={actionBusy === 'sweep'}
                  onClick={() => void handleSweepExpired()}
                >
                  <Wifi className="w-3.5 h-3.5" /> Sweep Expired
                </Button>
              </div>

              <div className="divide-y divide-slate-100 max-h-[250px] overflow-y-auto">
                {data.recentJobs.length === 0 ? (
                  <p className="text-xs text-slate-400 py-8 text-center">
                    No background jobs recorded yet.
                  </p>
                ) : (
                  data.recentJobs.map((job) => (
                    <div key={job.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-800 truncate">{job.job_type}</p>
                        <p className="text-slate-500 truncate">
                          {job.queue_name} • {new Date(job.created_at).toLocaleTimeString()}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Badge
                          tone={
                            job.status === 'completed'
                              ? 'green'
                              : job.status === 'failed'
                                ? 'red'
                                : 'amber'
                          }
                        >
                          {job.status}
                        </Badge>
                        {job.status === 'failed' && (
                          <Button
                            size="sm"
                            variant="ghost"
                            loading={actionBusy === `retry:${job.id}`}
                            onClick={() => void handleRetryJob(job.id)}
                          >
                            Retry
                          </Button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </Card>
          </div>

          {/* Generated Nginx Load Balancer Config & Infrastructure Audit Log */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card className="p-5 lg:col-span-2 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-semibold text-[#0F1E3D]">
                    Generated Nginx Load Balancer Config (default.conf)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Synchronized with your upstream node pool, drain states, timeouts, and routing algorithm
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="outline" onClick={() => void handleCopyNginx()}>
                    <Copy className="w-3.5 h-3.5" /> Copy
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      void downloadProtectedFile('/infrastructure/nginx-config', 'default.conf')
                    }
                  >
                    <Download className="w-3.5 h-3.5" /> Download default.conf
                  </Button>
                </div>
              </div>
              <pre className="p-4 rounded-2xl bg-[#0B1730] text-slate-100 text-xs font-mono overflow-x-auto max-h-[340px] leading-relaxed">
                {data.generatedNginxConfig}
              </pre>
            </Card>

            <Card className="p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-violet-700" />
                <h3 className="font-semibold text-[#0F1E3D]">Infrastructure Audit Log</h3>
              </div>
              <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto">
                {data.recentInfraLogs.length === 0 ? (
                  <p className="text-xs text-slate-400 py-8 text-center">
                    No infrastructure changes logged yet.
                  </p>
                ) : (
                  data.recentInfraLogs.map((log) => (
                    <div key={log.id} className="py-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-800 capitalize">
                          {log.action.replace(/_/g, ' ')}
                        </span>
                        <span className="text-slate-400">
                          {new Date(log.created_at).toLocaleTimeString()}
                        </span>
                      </div>
                      {log.resource_id && (
                        <p className="text-slate-500 font-mono mt-0.5">target: {log.resource_id}</p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* Add Upstream Node Modal */}
      <Modal
        open={addNodeOpen}
        onClose={() => setAddNodeOpen(false)}
        title="Add Load Balancer Upstream Node"
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleAddNode} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Instance ID</label>
              <input
                required
                value={newNode.id}
                onChange={(e) => setNewNode({ ...newNode, id: e.target.value.trim() })}
                placeholder="api-4"
                className="w-full px-3 py-2 rounded-xl border text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Display Label</label>
              <input
                required
                value={newNode.label}
                onChange={(e) => setNewNode({ ...newNode, label: e.target.value })}
                placeholder="Replica API Node 4"
                className="w-full px-3 py-2 rounded-xl border text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Host / Internal IP</label>
              <input
                required
                value={newNode.host}
                onChange={(e) => setNewNode({ ...newNode, host: e.target.value.trim() })}
                placeholder="10.0.1.14 or api-4"
                className="w-full px-3 py-2 rounded-xl border text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Port</label>
              <input
                type="number"
                required
                min={1}
                max={65535}
                value={newNode.port}
                onChange={(e) => setNewNode({ ...newNode, port: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Weight</label>
              <input
                type="number"
                min={1}
                max={100}
                value={newNode.weight}
                onChange={(e) => setNewNode({ ...newNode, weight: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Max Fails / Timeout (s)</label>
              <div className="flex gap-2">
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={newNode.maxFails}
                  onChange={(e) => setNewNode({ ...newNode, maxFails: Number(e.target.value) })}
                  className="w-1/2 px-3 py-2 rounded-xl border text-sm"
                />
                <input
                  type="number"
                  min={5}
                  max={300}
                  value={newNode.failTimeoutSec}
                  onChange={(e) =>
                    setNewNode({ ...newNode, failTimeoutSec: Number(e.target.value) })
                  }
                  className="w-1/2 px-3 py-2 rounded-xl border text-sm"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setAddNodeOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              Add Node
            </Button>
          </div>
        </form>
      </Modal>

      {/* Confirm Remove Upstream Node */}
      <ConfirmDialog
        open={Boolean(removeTarget)}
        title="Remove Upstream Node"
        message={`Remove "${removeTarget?.id}" (${removeTarget?.host}:${removeTarget?.port}) from the load balancer upstream pool?`}
        confirmLabel="Remove Node"
        loading={saving}
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => void handleRemoveNode()}
      />

      {/* Confirm Graceful Server Restart */}
      <ConfirmDialog
        open={shutdownConfirmOpen}
        title="Graceful Server Drain & Shutdown"
        message="This drains active HTTP connections on the current API node and sends SIGTERM so your container orchestrator or process manager restarts it cleanly. If running manually without a supervisor, you will need to start the backend process again."
        confirmLabel="Drain & Shutdown"
        loading={actionBusy === 'server:graceful_shutdown'}
        onCancel={() => setShutdownConfirmOpen(false)}
        onConfirm={() => void handleServerAction('graceful_shutdown')}
      />
    </PortalLayout>
  );
}
