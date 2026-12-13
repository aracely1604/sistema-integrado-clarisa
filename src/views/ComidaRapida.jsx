import React, { useState } from 'react';
import PuntoVenta from './PuntoVenta';
import Reloj from './Reloj';
import { cerrarSesion } from '../models/authModel';
import { obtenerProductosLocal } from '../models/productModel';
import MonitorPedidosWeb from './MonitorPedidosWeb';

import { useAuth } from '../controllers/AuthContext';
import { useNavigate } from 'react-router-dom';

function ComidaRapida({ notify }) {
  const navigate = useNavigate();
  const { usuario: sesion } = useAuth();
  
  const [mostrarMonitor, setMostrarMonitor] = useState(false);
  const [modoHistorial, setModoHistorial] = useState(false);

  if (!sesion) {
    setTimeout(() => navigate('login'), 0);
    return null;
  }

  const usuario = sesion.nombre || "cajero";
  const productos = obtenerProductosLocal('comidaRapida');

  return (
    <main className="dashboard-page">
      <header className="dashboard-topbar">
        <div>
          <p className="eyebrow">Cajero comida rápida: {usuario}</p>
          <h1>Punto de Venta Comida Rápida</h1>
          <Reloj />
        </div>
        <div className="admin-actions" style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
          <button data-tour="caja-pedidos-online" className="btn btn-primary" onClick={() => { setModoHistorial(false); setMostrarMonitor(true); }}>Ver Pedidos Online</button>
          <button className="btn btn-secondary" onClick={() => { setModoHistorial(true); setMostrarMonitor(true); }}>Historial de pedidos</button>

          <button className="btn btn-secondary" onClick={() => navigate('/admin')}>Volver a administración</button>

          <button className="btn btn-danger" onClick={() => cerrarSesion(navigate)}>Cerrar sesión</button>
        </div>
      </header>

      <PuntoVenta localId="comidaRapida" localNombre="Comida Rápida" productos={productos} usuario={usuario} notify={notify} />

      {mostrarMonitor && (
          <div className="modal-backdrop online-monitor-backdrop">
            <div className="modal-card online-monitor-modal">
              <MonitorPedidosWeb setMostrarMonitor={setMostrarMonitor} notify={notify} modoHistorialInicial={modoHistorial} />
            </div>
          </div>
      )}
    </main>
  );
}


export default ComidaRapida;
