import React, { useEffect, useState } from 'react';
import {
  Box, TextField, Button, Typography, InputAdornment, IconButton, Alert, Link,
  Checkbox, FormControlLabel, CircularProgress, Avatar,
} from '@mui/material';
import { useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { useNavigate, Link as RouterLink } from 'react-router-dom';
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import MailOutlineIcon from '@mui/icons-material/MailOutline';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import EventAvailableIcon from '@mui/icons-material/EventAvailable';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import PaymentsIcon from '@mui/icons-material/Payments';
import ShieldOutlinedIcon from '@mui/icons-material/ShieldOutlined';
import { useAuth } from '../../contexts/AuthContext';
import { companyApi } from '../../api/index';
import { getApiUrl } from '../../utils/helpers';

const schema = yup.object({
  email: yup.string().email('Enter a valid email address').required('Email is required'),
  password: yup.string().min(6, 'At least 6 characters').required('Password is required'),
});

const REMEMBER_KEY = 'hrms.rememberEmail';

const FEATURES = [
  { icon: <EventAvailableIcon fontSize="small" />, title: 'Attendance & leave', text: 'Check-ins, approvals and balances in one place' },
  { icon: <AccountTreeIcon fontSize="small" />, title: 'Projects & tasks', text: 'Assign work, track progress, review results' },
  { icon: <PaymentsIcon fontSize="small" />, title: 'Payroll & payslips', text: 'Accurate monthly runs with downloadable slips' },
];

const fieldSx = {
  '& .MuiOutlinedInput-root': {
    borderRadius: 2.5,
    bgcolor: 'background.paper',
    '& fieldset': { borderColor: 'divider' },
    '&:hover fieldset': { borderColor: 'text.disabled' },
    '&.Mui-focused fieldset': { borderWidth: 2 },
  },
};

const Login = () => {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [brand, setBrand] = useState(null);
  const [remember, setRemember] = useState(() => !!localStorage.getItem(REMEMBER_KEY));

  const { register, handleSubmit, formState: { errors } } = useForm({
    resolver: yupResolver(schema),
    defaultValues: { email: localStorage.getItem(REMEMBER_KEY) || '', password: '' },
  });

  useEffect(() => {
    companyApi.branding().then(({ data }) => setBrand(data.data)).catch(() => {});
  }, []);

  const name = brand?.companyName || 'HRMS';
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const logo = brand?.logo ? getApiUrl(`uploads/photos/${brand.logo}`) : null;

  const onSubmit = async (data) => {
    setError('');
    setLoading(true);
    try {
      await login(data.email, data.password);
      if (remember) localStorage.setItem(REMEMBER_KEY, data.email);
      else localStorage.removeItem(REMEMBER_KEY);
      navigate('/dashboard');
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to sign in. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const Logo = ({ size = 40 }) => (logo ? (
    <Avatar src={logo} variant="rounded" sx={{ width: size, height: size, borderRadius: 2, bgcolor: '#fff' }} />
  ) : (
    <Box sx={{
      width: size, height: size, borderRadius: 2, display: 'grid', placeItems: 'center',
      background: 'linear-gradient(135deg, #60a5fa 0%, #7c3aed 100%)', color: '#fff', fontWeight: 800, fontSize: size * 0.38,
      boxShadow: '0 6px 20px rgba(124,58,237,.35)',
    }}>{initials}</Box>
  ));

  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1.05fr 1fr' }, bgcolor: 'background.default' }}>
      {/* Brand panel */}
      <Box
        sx={{
          display: { xs: 'none', md: 'flex' }, flexDirection: 'column', justifyContent: 'space-between',
          position: 'relative', overflow: 'hidden', color: '#e2e8f0', p: { md: 6, lg: 8 },
          background: 'radial-gradient(1200px 600px at -10% -10%, #1e3a8a 0%, transparent 55%), radial-gradient(900px 500px at 110% 110%, #4c1d95 0%, transparent 55%), #0b1224',
        }}
      >
        {/* subtle grid texture */}
        <Box sx={{
          position: 'absolute', inset: 0, opacity: 0.07, pointerEvents: 'none',
          backgroundImage: 'linear-gradient(#fff 1px, transparent 1px), linear-gradient(90deg, #fff 1px, transparent 1px)',
          backgroundSize: '44px 44px',
          maskImage: 'radial-gradient(ellipse at center, #000 30%, transparent 75%)',
        }} />

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, position: 'relative' }}>
          <Logo />
          <Box>
            <Typography fontWeight={700} sx={{ color: '#fff', lineHeight: 1.2 }}>{name}</Typography>
            <Typography variant="caption" sx={{ color: '#94a3b8' }}>{brand?.tagline || 'People & Workforce Platform'}</Typography>
          </Box>
        </Box>

        <Box sx={{ position: 'relative', maxWidth: 520 }}>
          <Typography sx={{ fontSize: { md: 36, lg: 44 }, fontWeight: 800, lineHeight: 1.12, color: '#fff', letterSpacing: '-0.02em' }}>
            Everything your team needs,{' '}
            <Box component="span" sx={{ background: 'linear-gradient(90deg, #60a5fa, #a78bfa)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
              in one workspace.
            </Box>
          </Typography>
          <Typography sx={{ mt: 2, color: '#94a3b8', fontSize: 16, lineHeight: 1.6 }}>
            Manage people, time, pay and projects with clarity, from the first day to every day after.
          </Typography>

          <Box sx={{ mt: 5, display: 'flex', flexDirection: 'column', gap: 2.25 }}>
            {FEATURES.map((f) => (
              <Box key={f.title} sx={{ display: 'flex', gap: 2, alignItems: 'flex-start' }}>
                <Box sx={{
                  width: 38, height: 38, borderRadius: 2, display: 'grid', placeItems: 'center', flexShrink: 0,
                  bgcolor: 'rgba(255,255,255,.06)', border: '1px solid rgba(255,255,255,.1)', color: '#93c5fd',
                }}>{f.icon}</Box>
                <Box>
                  <Typography fontWeight={600} sx={{ color: '#f1f5f9', fontSize: 15 }}>{f.title}</Typography>
                  <Typography sx={{ color: '#94a3b8', fontSize: 13.5 }}>{f.text}</Typography>
                </Box>
              </Box>
            ))}
          </Box>
        </Box>

        <Typography variant="caption" sx={{ color: '#64748b', position: 'relative' }}>
          © {new Date().getFullYear()} {name}. All rights reserved.
        </Typography>
      </Box>

      {/* Form panel */}
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', p: { xs: 3, sm: 6 } }}>
        <Box sx={{ width: '100%', maxWidth: 400 }}>
          <Box sx={{ display: { xs: 'flex', md: 'none' }, alignItems: 'center', gap: 1.5, mb: 5 }}>
            <Logo size={38} />
            <Typography fontWeight={700}>{name}</Typography>
          </Box>

          <Typography variant="h4" fontWeight={800} sx={{ letterSpacing: '-0.02em' }}>Sign in</Typography>
          <Typography color="text.secondary" sx={{ mt: 1, mb: 4 }}>
            Welcome back. Enter your work credentials to continue.
          </Typography>

          {error && <Alert severity="error" sx={{ mb: 3, borderRadius: 2.5 }}>{error}</Alert>}

          <form onSubmit={handleSubmit(onSubmit)} noValidate>
            <Typography component="label" htmlFor="email" variant="body2" fontWeight={600} sx={{ display: 'block', mb: 0.75 }}>Work email</Typography>
            <TextField
              id="email" {...register('email')} fullWidth placeholder="name@company.com" autoComplete="email" autoFocus
              error={!!errors.email} helperText={errors.email?.message} sx={{ ...fieldSx, mb: 2.5 }}
              InputProps={{ startAdornment: <InputAdornment position="start"><MailOutlineIcon fontSize="small" sx={{ color: 'text.disabled' }} /></InputAdornment> }}
            />

            <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', mb: 0.75 }}>
              <Typography component="label" htmlFor="password" variant="body2" fontWeight={600}>Password</Typography>
              <Link component={RouterLink} to="/forgot-password" variant="body2" fontWeight={600} underline="hover">Forgot password?</Link>
            </Box>
            <TextField
              id="password" {...register('password')} fullWidth type={showPassword ? 'text' : 'password'} placeholder="••••••••"
              autoComplete="current-password" error={!!errors.password} helperText={errors.password?.message} sx={fieldSx}
              InputProps={{
                startAdornment: <InputAdornment position="start"><LockOutlinedIcon fontSize="small" sx={{ color: 'text.disabled' }} /></InputAdornment>,
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton onClick={() => setShowPassword((p) => !p)} edge="end" size="small" aria-label={showPassword ? 'Hide password' : 'Show password'}>
                      {showPassword ? <VisibilityOffIcon fontSize="small" /> : <VisibilityIcon fontSize="small" />}
                    </IconButton>
                  </InputAdornment>
                ),
              }}
            />

            <FormControlLabel
              sx={{ mt: 1.5, mb: 3 }}
              control={<Checkbox size="small" checked={remember} onChange={(e) => setRemember(e.target.checked)} />}
              label={<Typography variant="body2" color="text.secondary">Remember my email</Typography>}
            />

            <Button
              type="submit" fullWidth variant="contained" size="large" disabled={loading}
              endIcon={!loading && <ArrowForwardIcon />}
              sx={{
                py: 1.5, borderRadius: 2.5, fontSize: 15, fontWeight: 700,
                background: 'linear-gradient(135deg, #1976d2 0%, #5b21b6 100%)',
                boxShadow: '0 8px 24px rgba(25,118,210,.3)',
                '&:hover': { boxShadow: '0 10px 28px rgba(25,118,210,.4)' },
              }}
            >
              {loading ? <CircularProgress size={22} sx={{ color: '#fff' }} /> : 'Sign in'}
            </Button>
          </form>

          <Box sx={{ mt: 4, display: 'flex', alignItems: 'center', gap: 1, justifyContent: 'center', color: 'text.secondary' }}>
            <ShieldOutlinedIcon sx={{ fontSize: 16 }} />
            <Typography variant="caption">Secured connection · Contact HR if you can’t access your account</Typography>
          </Box>
        </Box>
      </Box>
    </Box>
  );
};

export default Login;
