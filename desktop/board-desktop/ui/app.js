const TRANSLATIONS = {
  es: {
    'app.logout': 'Cerrar sesión',
    'app.logout_success': 'Sesión cerrada.',
    'app.tab_audit': 'Auditoría',
    'app.tab_backups': 'Respaldos',
    'app.tab_bank_accounts': 'Cuentas bancarias',
    'app.tab_permissions': 'Permisos',
    'app.tab_raffles': 'Sorteos',
    'app.tab_users': 'Usuarios',
    'app.welcome': 'Bienvenido {username} {role}',
    'audit.col_action': 'Acción',
    'audit.col_actor': 'Actor',
    'audit.col_date': 'Fecha',
    'audit.col_entity': 'Entidad',
    'audit.col_ip': 'IP',
    'audit.col_source': 'Origen',
    'audit.empty_desc': 'No hay registros de auditoría para este filtro.',
    'audit.empty_title': 'Sin registros de auditoría',
    'audit.error_load': 'No se pudo cargar el registro de auditoría.',
    'audit.filter_all': 'Todos',
    'audit.filter_desktop': 'App Desktop',
    'audit.filter_system': 'Sistema',
    'audit.filter_web': 'Web',
    'audit.modal_detail_desc': 'Detalle completo del evento registrado en auditoría.',
    'audit.modal_detail_title': 'Detalle de auditoría',
    'audit.page_info': 'Página {page} de {total}',
    'audit.search_placeholder': 'Buscar por acción, actor, entidad o IP...',
    'audit.source_desktop': 'Desktop',
    'audit.source_system': 'Sistema',
    'audit.source_web': 'Web',
    'audit.title': 'Auditoría',
    'backups.action_create': 'Crear respaldo ahora',
    'backups.action_creating': 'Respaldando...',
    'backups.action_download': 'Descargar',
    'backups.action_schedule': 'Automático',
    'backups.auto_off_summary': 'Respaldos automáticos desactivados · Retención: {retention} copias en S3',
    'backups.auto_on_summary': 'Automático activo cada {interval} · Retención: {retention} copias · Próximo: {next}',
    'backups.col_actions': 'Acciones',
    'backups.col_date': 'Fecha',
    'backups.col_file': 'Archivo en S3',
    'backups.col_size': 'Tamaño / Datos',
    'backups.col_status': 'Estatus',
    'backups.col_trigger': 'Tipo',
    'backups.created_success': 'Respaldo guardado en AWS S3 ({size}).',
    'backups.delete_confirm_desc': '¿Seguro que deseas eliminar permanentemente el respaldo "{file}" de AWS S3?',
    'backups.delete_confirm_title': 'Eliminar respaldo',
    'backups.deleted_success': 'Respaldo eliminado de AWS S3.',
    'backups.downloaded_success': 'Respaldo descargado correctamente.',
    'backups.empty_desc': 'Crea un respaldo manual o activa los respaldos automáticos para proteger tu base de datos en AWS S3.',
    'backups.empty_title': 'Aún no hay respaldos',
    'backups.error_create': 'No se pudo generar el respaldo.',
    'backups.error_delete': 'No se pudo eliminar el respaldo.',
    'backups.error_download': 'No se pudo descargar el respaldo.',
    'backups.error_in_progress': 'Ya hay un respaldo en curso. Espera unos segundos.',
    'backups.error_load': 'No se pudieron cargar los respaldos.',
    'backups.error_save_settings': 'No se pudo guardar la configuración de respaldos.',
    'backups.field_auto_enabled': 'Activar respaldos automáticos en AWS S3',
    'backups.field_interval': 'Frecuencia',
    'backups.field_retention': 'Máximo de copias a conservar (1-100)',
    'backups.interval_1': 'Cada 1 hora',
    'backups.interval_6': 'Cada 6 horas',
    'backups.interval_12': 'Cada 12 horas',
    'backups.interval_24': 'Cada 24 horas (diario)',
    'backups.interval_72': 'Cada 3 días',
    'backups.interval_168': 'Cada 7 días (semanal)',
    'backups.meta_tables_rows': '{tables} tablas · {rows} filas',
    'backups.modal_schedule_desc': 'Configura cada cuánto tiempo se genera una copia completa de MySQL en AWS S3 y cuántas copias conservar.',
    'backups.modal_schedule_title': 'Respaldos automáticos',
    'backups.settings_saved': 'Configuración de respaldos guardada.',
    'backups.status_completed': 'Completado',
    'backups.status_failed': 'Fallido',
    'backups.title': 'Respaldos de BD (AWS S3)',
    'backups.trigger_auto': 'Automático',
    'backups.trigger_manual': 'Manual',
    'auth.brand_alt': 'Sorteos Capital',
    'auth.cancel_password_toggle': 'Mostrar u ocultar contraseña',
    'auth.create_account': 'Crear cuenta',
    'auth.email': 'Correo electrónico',
    'auth.error_account_inactive': 'Esta cuenta no está activa.',
    'auth.error_api_url_missing': 'APP_ONE_URL no está configurada en el archivo .env.',
    'auth.error_connection': 'No se pudo conectar con el servidor de Sorteos Capital.',
    'auth.error_email_taken': 'Ya existe una cuenta registrada con este correo.',
    'auth.error_forbidden': 'No tienes permiso para realizar esta acción.',
    'auth.error_generic': 'No se pudo completar la solicitud.',
    'auth.error_invalid_credentials': 'Correo o contraseña incorrectos.',
    'auth.error_invalid_email': 'Ingresa un correo electrónico válido.',
    'auth.error_invalid_password': 'La contraseña debe tener al menos 8 caracteres.',
    'auth.error_invalid_username': 'El nombre de usuario debe tener entre 3 y 50 caracteres (letras, números, ., _ o -).',
    'auth.error_request_already_pending': 'Ya existe una solicitud pendiente para este correo o nombre de usuario.',
    'auth.error_request_pending': 'Tu solicitud de registro aún está pendiente de aprobación.',
    'auth.error_request_rejected': 'Tu solicitud de registro fue rechazada.',
    'auth.error_session_expired': 'Tu sesión expiró. Vuelve a iniciar sesión.',
    'auth.error_username_taken': 'Este nombre de usuario ya está en uso.',
    'auth.have_account': '¿Ya tienes una cuenta?',
    'auth.login_fields_required': 'Ingresa tu correo electrónico y contraseña.',
    'auth.login_subtitle': 'Ingresa tus credenciales para acceder a tu cuenta.',
    'auth.login_title': 'Iniciar sesión',
    'auth.no_account': '¿No tienes una cuenta?',
    'auth.password': 'Contraseña',
    'auth.random_username': 'Generar nombre aleatorio',
    'auth.register_fields_required': 'Completa tu nombre de usuario, correo electrónico y contraseña.',
    'auth.register_request_sent': 'Tu solicitud fue enviada. Un administrador debe aprobar tu cuenta antes de que puedas iniciar sesión.',
    'auth.register_subtitle': 'Envía tus datos para solicitar acceso a Sorteos Capital.',
    'auth.register_title': 'Crear una cuenta',
    'auth.submit_login': 'Iniciar sesión',
    'auth.submit_register': 'Enviar solicitud',
    'auth.username': 'Nombre de usuario',
    'banks.action_create': 'Nueva cuenta',
    'banks.channel_cash': 'OXXO / Cajeros / Farmacias',
    'banks.channel_transfer': 'Exclusivo transferencias',
    'banks.col_bank': 'Banco',
    'banks.col_channel': 'Tipo',
    'banks.col_details': 'Datos de pago',
    'banks.col_holder': 'Titular',
    'banks.col_status': 'Estado',
    'banks.created_success': 'Cuenta bancaria creada correctamente.',
    'banks.delete_confirm_desc': '¿Seguro que deseas eliminar la cuenta de "{bank}"?',
    'banks.delete_confirm_title': 'Eliminar cuenta bancaria',
    'banks.deleted_success': 'Cuenta bancaria eliminada.',
    'banks.detail_account': 'Cta',
    'banks.detail_card': 'Tarjeta',
    'banks.detail_clabe': 'CLABE',
    'banks.empty_desc': 'Agrega cuentas de transferencia o pago en caja para vincularlas a tus sorteos.',
    'banks.empty_search_desc': 'Ninguna cuenta bancaria coincide con tu búsqueda.',
    'banks.empty_search_title': 'Sin coincidencias',
    'banks.empty_title': 'Aún no hay cuentas bancarias',
    'banks.search_placeholder': 'Buscar por banco, titular, tarjeta o CLABE...',
    'banks.error_bank_name': 'Ingresa el nombre del banco (mínimo 2 caracteres).',
    'banks.error_card_required': 'El número de tarjeta es obligatorio para pagos en OXXO/cajeros/farmacias.',
    'banks.error_holder_required': 'El nombre del titular es obligatorio para transferencias.',
    'banks.error_load': 'No se pudieron cargar las cuentas bancarias.',
    'banks.error_save': 'No se pudo guardar la cuenta bancaria.',
    'banks.error_transfer_detail': 'Ingresa al menos tarjeta, CLABE o número de cuenta.',
    'banks.field_account_number': 'Número de cuenta (opcional)',
    'banks.field_active': 'Cuenta activa',
    'banks.field_bank_name': 'Banco',
    'banks.field_bank_name_placeholder': 'Ej. BBVA, Santander, Banorte, Spin...',
    'banks.field_card_number': 'Número de tarjeta',
    'banks.field_channel': 'Modalidad de pago',
    'banks.field_clabe': 'CLABE interbancaria (18 dígitos)',
    'banks.field_holder_name': 'Nombre del titular',
    'banks.field_holder_placeholder': 'Ej. Nombre Completo del Titular',
    'banks.field_saturated': 'Marcar como cuenta saturada',
    'banks.modal_create_desc': 'Configura una cuenta bancaria para transferencias o depósitos en efectivo.',
    'banks.modal_create_title': 'Nueva cuenta bancaria',
    'banks.modal_edit_desc': 'Actualiza los datos o el estado de la cuenta bancaria.',
    'banks.modal_edit_title': 'Editar cuenta bancaria',
    'banks.status_active': 'Activa',
    'banks.status_inactive': 'Inactiva',
    'banks.status_saturated': 'Saturada',
    'banks.title': 'Cuentas bancarias',
    'banks.updated_success': 'Cuenta bancaria actualizada.',
    'common.accept': 'Aceptar',
    'common.back': 'Volver',
    'common.cancel': 'Cancelar',
    'common.clear_search': 'Limpiar búsqueda',
    'common.close': 'Cerrar',
    'common.confirm': 'Confirmar',
    'common.delete': 'Eliminar',
    'common.edit': 'Editar',
    'common.error': 'Ocurrió un error inesperado.',
    'common.next': 'Siguiente',
    'common.prev': 'Anterior',
    'common.refresh': 'Actualizar',
    'common.save': 'Guardar',
    'common.search': 'Buscar',
    'draw.action_download_png': 'Descargar tarjeta (PNG)',
    'draw.action_generate_grand': 'Generar tarjeta Premio Mayor',
    'draw.action_open': 'Ganadores',
    'draw.action_run': 'Elegir ganador de Sorteo Especial',
    'draw.action_run_again': 'Nuevo sorteo especial',
    'draw.card_date': 'Fecha:',
    'draw.card_first_name': 'Nombre:',
    'draw.card_footer': '¡FELICIDADES AL GANADOR!',
    'draw.card_last_name': 'Apellido:',
    'draw.card_prize': 'Premio:',
    'draw.card_raffle': 'Sorteo:',
    'draw.card_state': 'Estado:',
    'draw.card_status': 'Estatus:',
    'draw.card_status_paid': 'PAGADO',
    'draw.card_ticket': 'Boleto:',
    'draw.downloaded': 'Tarjeta del ganador descargada.',
    'draw.eligible_count': 'Boletos pagados participantes: {count}',
    'draw.error_draw': 'No se pudo realizar el sorteo especial.',
    'draw.error_invalid_ticket': 'Ingresa un número de boleto válido.',
    'draw.error_no_eligible': 'No hay boletos pagados/aprobados en ese rango de fechas.',
    'draw.error_ticket_not_paid': 'No se encontró un boleto pagado y aprobado con ese número.',
    'draw.field_date_from': 'Desde (opcional)',
    'draw.field_date_to': 'Hasta (opcional)',
    'draw.field_ruletazo_prize': 'Premio del Sorteo Especial (opcional, ej. Bono $5,000 MXN)',
    'draw.field_winning_ticket': 'Número de boleto ganador oficial',
    'draw.grand_badge': 'GANADOR DEL PREMIO MAYOR',
    'draw.grand_footer': '¡FELICIDADES AL GANADOR DEL PREMIO MAYOR!',
    'draw.modal_desc': 'Elige entre generar una tarjeta de Sorteo Especial (sin foto del premio mayor) o la tarjeta oficial del Ganador del Premio Mayor.',
    'draw.modal_title': 'Ganadores: {name}',
    'draw.mode_grand_prize': 'Premio Mayor',
    'draw.mode_ruletazo': 'Sorteo Especial',
    'draw.ruletazo_badge': 'GANADOR DE SORTEO ESPECIAL',
    'draw.ruletazo_default_note': 'SORTEO ESPECIAL · TU BOLETO SIGUE PARTICIPANDO POR EL PREMIO MAYOR',
    'draw.ruletazo_footer': '¡FELICIDADES GANADOR DE SORTEO ESPECIAL!',
    'draw.ruletazo_rail': 'SORTEO ESPECIAL',
    'draw.spinning': 'Eligiendo ganador al azar...',
    'modal.are_you_sure': '¿Estás seguro?',
    'modal.delete_confirm_desc': 'Esta acción no se puede deshacer.',
    'modal.delete_confirm_title': '¿Eliminar elemento?',
    'nav.account': 'Cuenta',
    'nav.aria_nav': 'Navegación principal',
    'nav.audit': 'Auditoría',
    'nav.backups': 'Respaldos',
    'nav.banks': 'Cuentas',
    'nav.close_drawer': 'Cerrar menú lateral',
    'nav.menu': 'Menú',
    'nav.navigation': 'Navegación',
    'nav.permissions': 'Permisos',
    'nav.profile': 'Perfil',
    'nav.quick_actions': 'Acciones rápidas',
    'nav.raffles': 'Sorteos',
    'nav.toggle_drawer': 'Alternar menú lateral',
    'nav.users': 'Usuarios',
    'perms.error_load': 'No se pudieron cargar los permisos.',
    'perms.error_save': 'No se pudieron guardar los permisos del rol.',
    'perms.module_audit': 'Auditoría',
    'perms.module_backups': 'Respaldos de BD',
    'perms.module_bank_accounts': 'Cuentas bancarias',
    'perms.module_orders': 'Pagos y apartados',
    'perms.module_permissions': 'Roles y permisos',
    'perms.module_raffles': 'Sorteos',
    'perms.module_registration_requests': 'Solicitudes de registro',
    'perms.module_users': 'Usuarios',
    'perms.saved_success': 'Permisos del rol actualizados correctamente.',
    'perms.superadmin_lock_hint': 'Los permisos críticos de superadmin permanecen protegidos.',
    'perms.title': 'Roles y permisos',
    'requests.action_approve': 'Aprobar',
    'requests.action_reject': 'Rechazar',
    'requests.approved_success': 'Solicitud aprobada y usuario creado.',
    'requests.col_date': 'Fecha',
    'requests.col_email': 'Correo',
    'requests.col_ip': 'IP',
    'requests.col_status': 'Estatus',
    'requests.col_username': 'Usuario',
    'requests.empty_desc': 'No hay solicitudes de registro registradas.',
    'requests.empty_title': 'Sin solicitudes',
    'requests.error_load': 'No se pudieron cargar las solicitudes.',
    'requests.field_initial_role': 'Rol inicial al aprobar',
    'requests.field_reject_note': 'Motivo de rechazo (opcional)',
    'requests.modal_approve_desc': 'Selecciona el rol inicial para el nuevo usuario "{username}".',
    'requests.modal_approve_title': 'Aprobar solicitud',
    'requests.modal_reject_desc': '¿Rechazar la solicitud de acceso de "{username}"?',
    'requests.modal_reject_title': 'Rechazar solicitud',
    'requests.rejected_success': 'Solicitud rechazada.',
    'requests.status_approved': 'Aprobada',
    'requests.status_pending': 'Pendiente',
    'requests.status_rejected': 'Rechazada',
    'requests.tab_label': 'Solicitudes',
    'payments.action_approve': 'Validar / Aprobar',
    'payments.action_attention': 'Necesita atención',
    'payments.action_export_csv': 'Exportar CSV',
    'payments.action_open_receipt': 'Abrir comprobante',
    'payments.action_release': 'Liberar boletos',
    'payments.action_review': 'Revisar pago',
    'payments.approved_success': 'Pago aprobado correctamente.',
    'payments.attention_success': 'Pago marcado como Necesita atención.',
    'payments.export_csv_empty': 'No hay boletos pagados aprobados para exportar en este sorteo.',
    'payments.export_csv_error': 'No se pudo exportar la lista de boletos pagados.',
    'payments.export_csv_success': 'Lista oficial exportada ({count} boletos pagados).',
    'payments.col_account': 'Cuenta / Canal',
    'payments.col_buyer': 'Participante',
    'payments.col_date': 'Apartado',
    'payments.col_receipt': 'Comprobante',
    'payments.col_status': 'Estatus',
    'payments.col_tickets': 'Boletos',
    'payments.col_total': 'Total',
    'payments.empty_desc': 'No hay apartados ni pagos registrados con este filtro.',
    'payments.empty_title': 'Sin pagos registrados',
    'payments.error_load': 'No se pudieron cargar los pagos del sorteo.',
    'payments.error_note_required': 'Escribe el mensaje indicando qué faltó o el error detectado.',
    'payments.error_review': 'No se pudo actualizar el estatus del pago.',
    'payments.field_note': 'Mensaje para el participante (obligatorio si necesita atención)',
    'payments.field_note_placeholder': 'Ej. No se aprecia la clave de rastreo / el monto no coincide...',
    'payments.filter_all': 'Todos',
    'payments.label_buyer': 'Participante',
    'payments.label_channel': 'Canal / Cuenta',
    'payments.label_phone': 'Teléfono',
    'payments.label_state': 'Estado',
    'payments.label_tickets': 'Boletos',
    'payments.label_total': 'Total a pagar',
    'payments.modal_desc': 'Revisa el comprobante subido y valida el pago o solicita corrección al participante.',
    'payments.modal_title': 'Revisión de pago',
    'payments.loading_receipt': 'Cargando comprobante privado...',
    'payments.no_receipt': 'Sin comprobante subido todavía.',
    'payments.pagination_info': 'Página {page} de {totalPages} · {total} registros',
    'payments.receipt_attached': 'Adjunto',
    'payments.receipt_none': 'Sin subir',
    'payments.released_success': 'Boletos liberados correctamente.',
    'payments.search_placeholder': 'Buscar por nombre, teléfono o boleto...',
    'payments.status_approved': 'Aprobado',
    'payments.status_attention': 'Atención',
    'payments.status_expired': 'Expirado',
    'payments.status_in_review': 'En revisión',
    'payments.status_unpaid': 'No pagado',
    'payments.title': 'Pagos: {name}',
    'raffles.action_add_photo': 'Agregar',
    'raffles.action_create': 'Nuevo sorteo',
    'raffles.action_remove_photo': 'Quitar foto',
    'raffles.action_upload_photo': 'Subir',
    'raffles.action_view_payments': 'Ver pagos',
    'raffles.banks_empty_hint': 'No hay cuentas bancarias creadas aún. Agrégalas en la pestaña Cuentas bancarias.',
    'raffles.field_bank_accounts': 'Cuentas bancarias vinculadas a este sorteo',
    'raffles.col_cutoff_date': 'Fecha de corte',
    'raffles.col_end_date': 'Fecha de finalización',
    'raffles.col_name': 'Sorteo',
    'raffles.col_price': 'Precio',
    'raffles.col_status': 'Estado',
    'raffles.col_tickets': 'Boletos',
    'raffles.created_success': 'Sorteo creado correctamente.',
    'raffles.delete_confirm_desc': '¿Seguro que deseas eliminar permanentemente el sorteo "{name}"?',
    'raffles.delete_confirm_title': 'Eliminar sorteo',
    'raffles.deleted_success': 'Sorteo eliminado correctamente.',
    'raffles.empty_desc': 'Crea el primer sorteo para comenzar a gestionarlos.',
    'raffles.empty_search_desc': 'Ningún sorteo coincide con tu búsqueda.',
    'raffles.empty_search_title': 'Sin coincidencias',
    'raffles.empty_title': 'Aún no hay sorteos',
    'raffles.error_cutoff_after_end': 'La fecha de corte debe ser anterior o igual a la fecha de finalización.',
    'raffles.error_has_paid_orders': 'No se puede eliminar un sorteo con pagos aprobados o en revisión. Ciérralo o márcalo como completado.',
    'raffles.error_dates_required': 'Debes indicar la fecha de corte y la fecha de finalización.',
    'raffles.error_invalid_min_paid': 'El porcentaje mínimo pagado debe ser un número entero entre 0 y 100.',
    'raffles.error_invalid_name': 'El nombre del sorteo debe tener entre 2 y 150 caracteres.',
    'raffles.error_invalid_photo_url': 'Ingresa una URL de imagen válida (http:// o https://).',
    'raffles.error_invalid_price': 'Ingresa un precio válido mayor o igual a 0.',
    'raffles.error_invalid_tickets': 'El número de boletos debe ser un entero entre 1 y 10,000,000.',
    'raffles.error_load': 'No se pudieron cargar los sorteos.',
    'raffles.error_photo_too_large': 'La imagen supera el límite de 5 MB.',
    'raffles.error_photo_upload': 'No se pudo subir la imagen.',
    'raffles.error_save': 'No se pudo guardar el sorteo.',
    'raffles.error_secondary_limit': 'Puedes agregar un máximo de 20 fotos secundarias.',
    'raffles.field_currency': 'Moneda',
    'raffles.field_cutoff_date': 'Fecha de corte',
    'raffles.field_description': 'Descripción',
    'raffles.field_description_placeholder': 'Detalles del premio, dinámica o reglas del sorteo...',
    'raffles.field_end_date': 'Fecha de finalización',
    'raffles.field_main_photo': 'Foto principal (URL o subir)',
    'raffles.field_main_photo_placeholder': 'https://... o sube una imagen',
    'raffles.field_min_paid_percent': 'Mínimo pagado % (0 = sin mínimo)',
    'raffles.field_name': 'Nombre del sorteo',
    'raffles.field_name_placeholder': 'Ej. Gran Sorteo de Verano',
    'raffles.field_price': 'Precio por boleto',
    'raffles.field_secondary_photo_placeholder': 'https://... y presiona Agregar',
    'raffles.field_secondary_photos': 'Fotos secundarias',
    'raffles.field_show_paid_progress': 'Mostrar barra de progreso en la web',
    'raffles.field_status': 'Estado',
    'raffles.field_tickets': 'Número de boletos',
    'raffles.modal_create_desc': 'Define los datos principales, fechas, fotos, boletos y precio del sorteo.',
    'raffles.modal_create_title': 'Nuevo sorteo',
    'raffles.modal_edit_desc': 'Actualiza los datos, fechas, fotos, boletos o precio del sorteo.',
    'raffles.modal_edit_title': 'Editar sorteo',
    'raffles.photo_preview_alt': 'Vista previa de foto',
    'raffles.photo_uploaded': 'Imagen subida correctamente.',
    'raffles.search_placeholder': 'Buscar por nombre, UUID o descripción...',
    'raffles.selected_count': '{count} seleccionado',
    'raffles.status_active': 'Activo',
    'raffles.status_closed': 'Cerrado',
    'raffles.status_completed': 'Completado',
    'raffles.status_draft': 'Borrador',
    'raffles.status_rescheduled': 'Reprogramado',
    'raffles.progress_format': 'Pagados: {paid}%',
    'raffles.progress_goal_format': 'Pagados: {paid}% / Meta: {min}%',
    'raffles.in_review_format': 'En rev.: {count}',
    'raffles.tickets_format': '{count} boletos',
    'raffles.title': 'Sorteos',
    'raffles.updated_success': 'Sorteo actualizado correctamente.',
    'roles.admin': 'Admin',
    'roles.moderator': 'Moderador',
    'roles.superadmin': 'Superadmin',
    'users.col_created': 'Creado',
    'users.col_email': 'Correo',
    'users.col_role': 'Rol',
    'users.col_status': 'Estatus',
    'users.col_username': 'Usuario',
    'users.empty_desc': 'No hay usuarios registrados.',
    'users.empty_title': 'Sin usuarios',
    'users.error_load': 'No se pudieron cargar los usuarios.',
    'users.error_save': 'No se pudo actualizar el usuario.',
    'users.error_self_modify': 'No puedes cambiar tu propio rol ni desactivar tu propia cuenta.',
    'users.field_role': 'Rol',
    'users.field_status': 'Estatus de la cuenta',
    'users.modal_edit_desc': 'Actualiza el rol o estatus de acceso de "{username}".',
    'users.modal_edit_title': 'Editar usuario',
    'users.status_active': 'Activo',
    'users.status_disabled': 'Deshabilitado',
    'users.status_suspended': 'Suspendido',
    'users.tab_label': 'Usuarios',
    'users.title': 'Usuarios y solicitudes',
    'users.updated_success': 'Usuario actualizado correctamente.',
  },
  en: {
    'app.logout': 'Sign out',
    'app.logout_success': 'Signed out.',
    'app.tab_audit': 'Audit log',
    'app.tab_backups': 'Backups',
    'app.tab_bank_accounts': 'Bank accounts',
    'app.tab_permissions': 'Permissions',
    'app.tab_raffles': 'Raffles',
    'app.tab_users': 'Users',
    'app.welcome': 'Welcome {username} {role}',
    'audit.col_action': 'Action',
    'audit.col_actor': 'Actor',
    'audit.col_date': 'Date',
    'audit.col_entity': 'Entity',
    'audit.col_ip': 'IP',
    'audit.col_source': 'Source',
    'audit.empty_desc': 'No audit log entries match this filter.',
    'audit.empty_title': 'No audit logs',
    'audit.error_load': 'Failed to load audit logs.',
    'audit.filter_all': 'All',
    'audit.filter_desktop': 'Desktop App',
    'audit.filter_system': 'System',
    'audit.filter_web': 'Web',
    'audit.modal_detail_desc': 'Full details of the recorded audit event.',
    'audit.modal_detail_title': 'Audit event details',
    'audit.page_info': 'Page {page} of {total}',
    'audit.search_placeholder': 'Search by action, actor, entity, or IP...',
    'audit.source_desktop': 'Desktop',
    'audit.source_system': 'System',
    'audit.source_web': 'Web',
    'audit.title': 'Audit log',
    'backups.action_create': 'Create backup now',
    'backups.action_creating': 'Backing up...',
    'backups.action_download': 'Download',
    'backups.action_schedule': 'Automatic',
    'backups.auto_off_summary': 'Automatic backups disabled · Retention: {retention} copies in S3',
    'backups.auto_on_summary': 'Automatic active every {interval} · Retention: {retention} copies · Next: {next}',
    'backups.col_actions': 'Actions',
    'backups.col_date': 'Date',
    'backups.col_file': 'S3 File',
    'backups.col_size': 'Size / Data',
    'backups.col_status': 'Status',
    'backups.col_trigger': 'Trigger',
    'backups.created_success': 'Backup saved to AWS S3 ({size}).',
    'backups.delete_confirm_desc': 'Are you sure you want to permanently delete backup "{file}" from AWS S3?',
    'backups.delete_confirm_title': 'Delete backup',
    'backups.deleted_success': 'Backup deleted from AWS S3.',
    'backups.downloaded_success': 'Backup downloaded successfully.',
    'backups.empty_desc': 'Run a manual backup or enable automatic backups to protect your database in AWS S3.',
    'backups.empty_title': 'No backups yet',
    'backups.error_create': 'Failed to create database backup.',
    'backups.error_delete': 'Failed to delete backup.',
    'backups.error_download': 'Failed to download backup.',
    'backups.error_in_progress': 'A backup is already running. Please wait a few seconds.',
    'backups.error_load': 'Failed to load backups.',
    'backups.error_save_settings': 'Failed to save backup settings.',
    'backups.field_auto_enabled': 'Enable automatic AWS S3 backups',
    'backups.field_interval': 'Frequency',
    'backups.field_retention': 'Max copies to keep (1-100)',
    'backups.interval_1': 'Every 1 hour',
    'backups.interval_6': 'Every 6 hours',
    'backups.interval_12': 'Every 12 hours',
    'backups.interval_24': 'Every 24 hours (daily)',
    'backups.interval_72': 'Every 3 days',
    'backups.interval_168': 'Every 7 days (weekly)',
    'backups.meta_tables_rows': '{tables} tables · {rows} rows',
    'backups.modal_schedule_desc': 'Configure how often a full MySQL dump is saved to AWS S3 and how many copies to retain.',
    'backups.modal_schedule_title': 'Automatic backups',
    'backups.settings_saved': 'Backup schedule settings saved.',
    'backups.status_completed': 'Completed',
    'backups.status_failed': 'Failed',
    'backups.title': 'Database Backups (AWS S3)',
    'backups.trigger_auto': 'Automatic',
    'backups.trigger_manual': 'Manual',
    'auth.brand_alt': 'Sorteos Capital',
    'auth.cancel_password_toggle': 'Show or hide password',
    'auth.create_account': 'Create account',
    'auth.email': 'Email address',
    'auth.error_account_inactive': 'This account is not active.',
    'auth.error_api_url_missing': 'APP_ONE_URL is not configured in .env.',
    'auth.error_connection': 'Unable to connect to Sorteos Capital server.',
    'auth.error_email_taken': 'An account with this email already exists.',
    'auth.error_forbidden': 'You do not have permission to perform this action.',
    'auth.error_generic': 'Could not complete the request.',
    'auth.error_invalid_credentials': 'Invalid email or password.',
    'auth.error_invalid_email': 'Please enter a valid email address.',
    'auth.error_invalid_password': 'Password must be at least 8 characters long.',
    'auth.error_invalid_username': 'Username must be 3-50 characters (letters, numbers, ., _, or -).',
    'auth.error_request_already_pending': 'A registration request for this email or username is already pending.',
    'auth.error_request_pending': 'Your registration request is still pending approval.',
    'auth.error_request_rejected': 'Your registration request was rejected.',
    'auth.error_session_expired': 'Your session expired. Please sign in again.',
    'auth.error_username_taken': 'This username is already taken.',
    'auth.have_account': 'Already have an account?',
    'auth.login_fields_required': 'Please enter your email address and password.',
    'auth.login_subtitle': 'Enter your credentials to access your account.',
    'auth.login_title': 'Sign in',
    'auth.no_account': "Don't have an account?",
    'auth.password': 'Password',
    'auth.random_username': 'Generate random username',
    'auth.register_fields_required': 'Please enter your username, email address, and password.',
    'auth.register_request_sent': 'Your registration request has been submitted. An administrator must approve your account before you can sign in.',
    'auth.register_subtitle': 'Submit your details to request access to Sorteos Capital.',
    'auth.register_title': 'Create an account',
    'auth.submit_login': 'Sign in',
    'auth.submit_register': 'Submit request',
    'auth.username': 'Username',
    'banks.action_create': 'New account',
    'banks.channel_cash': 'OXXO / ATMs / Pharmacies',
    'banks.channel_transfer': 'Transfers only',
    'banks.col_bank': 'Bank',
    'banks.col_channel': 'Channel',
    'banks.col_details': 'Account details',
    'banks.col_holder': 'Holder',
    'banks.col_status': 'Status',
    'banks.created_success': 'Bank account created successfully.',
    'banks.delete_confirm_desc': 'Are you sure you want to delete the "{bank}" account?',
    'banks.delete_confirm_title': 'Delete bank account',
    'banks.deleted_success': 'Bank account deleted.',
    'banks.detail_account': 'Acct',
    'banks.detail_card': 'Card',
    'banks.detail_clabe': 'CLABE',
    'banks.empty_desc': 'Add transfer or cash deposit accounts to link them to your raffles.',
    'banks.empty_search_desc': 'No bank accounts match your search.',
    'banks.empty_search_title': 'No matches',
    'banks.empty_title': 'No bank accounts yet',
    'banks.search_placeholder': 'Search by bank, holder, card, or CLABE...',
    'banks.error_bank_name': 'Enter the bank name (at least 2 characters).',
    'banks.error_card_required': 'Card number is required for cash deposit accounts.',
    'banks.error_holder_required': 'Account holder name is required for transfers.',
    'banks.error_load': 'Failed to load bank accounts.',
    'banks.error_save': 'Failed to save bank account.',
    'banks.error_transfer_detail': 'Provide at least card number, CLABE, or account number.',
    'banks.field_account_number': 'Account number (optional)',
    'banks.field_active': 'Account active',
    'banks.field_bank_name': 'Bank name',
    'banks.field_bank_name_placeholder': 'e.g. BBVA, Santander, Banorte...',
    'banks.field_card_number': 'Card number',
    'banks.field_channel': 'Payment channel',
    'banks.field_clabe': 'CLABE (18 digits)',
    'banks.field_holder_name': 'Account holder name',
    'banks.field_holder_placeholder': 'e.g. Full Holder Name',
    'banks.field_saturated': 'Mark as saturated',
    'banks.modal_create_desc': 'Configure a bank account for transfers or cash deposits.',
    'banks.modal_create_title': 'New bank account',
    'banks.modal_edit_desc': 'Update bank account details or status.',
    'banks.modal_edit_title': 'Edit bank account',
    'banks.status_active': 'Active',
    'banks.status_inactive': 'Inactive',
    'banks.status_saturated': 'Saturated',
    'banks.title': 'Bank accounts',
    'banks.updated_success': 'Bank account updated.',
    'common.accept': 'OK',
    'common.back': 'Back',
    'common.cancel': 'Cancel',
    'common.clear_search': 'Clear search',
    'common.close': 'Close',
    'common.confirm': 'Confirm',
    'common.delete': 'Delete',
    'common.edit': 'Edit',
    'common.error': 'An unexpected error occurred.',
    'common.next': 'Next',
    'common.prev': 'Previous',
    'common.refresh': 'Refresh',
    'common.save': 'Save',
    'common.search': 'Search',
    'draw.action_download_png': 'Download card (PNG)',
    'draw.action_generate_grand': 'Generate Grand Prize card',
    'draw.action_open': 'Winners',
    'draw.action_run': 'Pick Special Draw winner',
    'draw.action_run_again': 'New special draw',
    'draw.card_date': 'Date:',
    'draw.card_first_name': 'First name:',
    'draw.card_footer': 'CONGRATULATIONS WINNER!',
    'draw.card_last_name': 'Last name:',
    'draw.card_prize': 'Prize:',
    'draw.card_raffle': 'Raffle:',
    'draw.card_state': 'State:',
    'draw.card_status': 'Status:',
    'draw.card_status_paid': 'PAID',
    'draw.card_ticket': 'Ticket:',
    'draw.downloaded': 'Winner card downloaded.',
    'draw.eligible_count': 'Eligible paid tickets: {count}',
    'draw.error_draw': 'Failed to run special draw.',
    'draw.error_invalid_ticket': 'Enter a valid ticket number.',
    'draw.error_no_eligible': 'No paid/approved tickets were found in this date range.',
    'draw.error_ticket_not_paid': 'No approved paid ticket was found with that number.',
    'draw.field_date_from': 'From date (optional)',
    'draw.field_date_to': 'To date (optional)',
    'draw.field_ruletazo_prize': 'Special Draw prize (optional, e.g. $5,000 MXN Bonus)',
    'draw.field_winning_ticket': 'Official winning ticket number',
    'draw.grand_badge': 'GRAND PRIZE WINNER',
    'draw.grand_footer': 'CONGRATULATIONS GRAND PRIZE WINNER!',
    'draw.modal_desc': 'Choose between a Special Draw winner card (without main prize photo) or the official Grand Prize winner card.',
    'draw.modal_title': 'Winners: {name}',
    'draw.mode_grand_prize': 'Grand Prize',
    'draw.mode_ruletazo': 'Special Draw',
    'draw.ruletazo_badge': 'SPECIAL DRAW WINNER',
    'draw.ruletazo_default_note': 'SPECIAL DRAW · YOUR TICKET REMAINS ELIGIBLE FOR THE GRAND PRIZE',
    'draw.ruletazo_footer': 'CONGRATULATIONS SPECIAL DRAW WINNER!',
    'draw.ruletazo_rail': 'SPECIAL DRAW',
    'draw.spinning': 'Picking random winner...',
    'modal.are_you_sure': 'Are you sure?',
    'modal.delete_confirm_desc': 'This action cannot be undone.',
    'modal.delete_confirm_title': 'Delete item?',
    'nav.account': 'Account',
    'nav.aria_nav': 'Main navigation',
    'nav.banks': 'Accounts',
    'nav.close_drawer': 'Close side menu',
    'nav.menu': 'Menu',
    'nav.navigation': 'Navigation',
    'nav.profile': 'Profile',
    'nav.quick_actions': 'Quick actions',
    'nav.raffles': 'Raffles',
    'nav.toggle_drawer': 'Toggle side menu',
    'payments.action_approve': 'Approve',
    'payments.action_attention': 'Needs attention',
    'payments.action_export_csv': 'Export CSV',
    'payments.action_open_receipt': 'Open receipt',
    'payments.action_release': 'Release tickets',
    'payments.action_review': 'Review payment',
    'payments.approved_success': 'Payment approved successfully.',
    'payments.attention_success': 'Payment marked as Needs attention.',
    'payments.export_csv_empty': 'No approved paid tickets to export for this raffle.',
    'payments.export_csv_error': 'Failed to export paid tickets list.',
    'payments.export_csv_success': 'Official list exported ({count} paid tickets).',
    'payments.col_account': 'Account / Channel',
    'payments.col_buyer': 'Participant',
    'payments.col_date': 'Reserved',
    'payments.col_receipt': 'Receipt',
    'payments.col_status': 'Status',
    'payments.col_tickets': 'Tickets',
    'payments.col_total': 'Total',
    'payments.empty_desc': 'No orders or payments found for this filter.',
    'payments.empty_title': 'No payments yet',
    'payments.error_load': 'Failed to load raffle payments.',
    'payments.error_note_required': 'Enter a note explaining what is missing or needs attention.',
    'payments.error_review': 'Failed to update payment status.',
    'payments.field_note': 'Message for participant (required for Needs attention)',
    'payments.field_note_placeholder': 'e.g. Tracking key is not legible / amount does not match...',
    'payments.filter_all': 'All',
    'payments.label_buyer': 'Participant',
    'payments.label_channel': 'Channel / Account',
    'payments.label_phone': 'Phone',
    'payments.label_state': 'State',
    'payments.label_tickets': 'Tickets',
    'payments.label_total': 'Total due',
    'payments.modal_desc': 'Inspect the uploaded receipt and approve or request corrections.',
    'payments.modal_title': 'Payment review',
    'payments.loading_receipt': 'Loading private receipt...',
    'payments.no_receipt': 'No receipt uploaded yet.',
    'payments.pagination_info': 'Page {page} of {totalPages} · {total} orders',
    'payments.receipt_attached': 'Attached',
    'payments.receipt_none': 'None',
    'payments.released_success': 'Tickets released successfully.',
    'payments.search_placeholder': 'Search by name, phone, or ticket...',
    'payments.status_approved': 'Approved',
    'payments.status_attention': 'Attention',
    'payments.status_expired': 'Expired',
    'payments.status_in_review': 'In review',
    'payments.status_unpaid': 'Unpaid',
    'payments.title': 'Payments: {name}',
    'raffles.action_add_photo': 'Add',
    'raffles.action_create': 'New raffle',
    'raffles.action_remove_photo': 'Remove photo',
    'raffles.action_upload_photo': 'Upload',
    'raffles.action_view_payments': 'View payments',
    'raffles.banks_empty_hint': 'No bank accounts yet. Add them in the Bank accounts tab.',
    'raffles.field_bank_accounts': 'Linked bank accounts for this raffle',
    'raffles.col_cutoff_date': 'Cutoff date',
    'raffles.col_end_date': 'End date',
    'raffles.col_name': 'Raffle',
    'raffles.col_price': 'Price',
    'raffles.col_status': 'Status',
    'raffles.col_tickets': 'Tickets',
    'raffles.created_success': 'Raffle created successfully.',
    'raffles.delete_confirm_desc': 'Are you sure you want to permanently delete "{name}"?',
    'raffles.delete_confirm_title': 'Delete raffle',
    'raffles.deleted_success': 'Raffle deleted successfully.',
    'raffles.empty_desc': 'Create your first raffle to get started.',
    'raffles.empty_search_desc': 'No raffles match your search.',
    'raffles.empty_search_title': 'No matches',
    'raffles.empty_title': 'No raffles yet',
    'raffles.error_cutoff_after_end': 'Cutoff date must be earlier than or equal to end date.',
    'raffles.error_has_paid_orders': 'Cannot delete a raffle with approved or under-review orders. Close or complete it instead.',
    'raffles.error_dates_required': 'Both cutoff date and end date are required.',
    'raffles.error_invalid_min_paid': 'Minimum paid percentage must be an integer between 0 and 100.',
    'raffles.error_invalid_name': 'Raffle name must be between 2 and 150 characters.',
    'raffles.error_invalid_photo_url': 'Enter a valid image URL (http:// or https://).',
    'raffles.error_invalid_price': 'Enter a valid price greater than or equal to 0.',
    'raffles.error_invalid_tickets': 'Ticket count must be an integer between 1 and 10,000,000.',
    'raffles.error_load': 'Failed to load raffles.',
    'raffles.error_photo_too_large': 'Image exceeds the 5 MB limit.',
    'raffles.error_photo_upload': 'Failed to upload image.',
    'raffles.error_save': 'Failed to save raffle.',
    'raffles.error_secondary_limit': 'You can add up to 20 secondary photos.',
    'raffles.field_currency': 'Currency',
    'raffles.field_cutoff_date': 'Cutoff date',
    'raffles.field_description': 'Description',
    'raffles.field_description_placeholder': 'Prize details, rules, or notes...',
    'raffles.field_end_date': 'End date',
    'raffles.field_main_photo': 'Main photo (URL or upload)',
    'raffles.field_main_photo_placeholder': 'https://... or upload an image',
    'raffles.field_min_paid_percent': 'Minimum paid % (0 = no minimum)',
    'raffles.field_name': 'Raffle name',
    'raffles.field_name_placeholder': 'e.g. Summer Giveaway #1',
    'raffles.field_price': 'Ticket price',
    'raffles.field_secondary_photo_placeholder': 'https://... and click Add',
    'raffles.field_secondary_photos': 'Secondary photos',
    'raffles.field_show_paid_progress': 'Show progress bar on website',
    'raffles.field_status': 'Status',
    'raffles.field_tickets': 'Number of tickets',
    'raffles.modal_create_desc': 'Configure raffle details, dates, photos, ticket count, and price.',
    'raffles.modal_create_title': 'Create raffle',
    'raffles.modal_edit_desc': 'Update raffle details, dates, photos, tickets, or price.',
    'raffles.modal_edit_title': 'Edit raffle',
    'raffles.photo_preview_alt': 'Photo preview',
    'raffles.photo_uploaded': 'Image uploaded successfully.',
    'raffles.search_placeholder': 'Search by name, UUID, or description...',
    'raffles.selected_count': '{count} selected',
    'raffles.status_active': 'Active',
    'raffles.status_closed': 'Closed',
    'raffles.status_completed': 'Completed',
    'raffles.status_draft': 'Draft',
    'raffles.status_rescheduled': 'Rescheduled',
    'raffles.progress_format': 'Paid: {paid}%',
    'raffles.progress_goal_format': 'Paid: {paid}% / Goal: {min}%',
    'raffles.in_review_format': 'Review: {count}',
    'raffles.tickets_format': '{count} tickets',
    'raffles.title': 'Raffles',
    'raffles.updated_success': 'Raffle updated successfully.',
    'roles.admin': 'Admin',
    'roles.moderator': 'Moderator',
    'roles.superadmin': 'Superadmin',
    'nav.audit': 'Audit',
    'nav.backups': 'Backups',
    'nav.permissions': 'Permissions',
    'nav.users': 'Users',
    'perms.error_load': 'Failed to load permissions.',
    'perms.error_save': 'Failed to save role permissions.',
    'perms.module_audit': 'Audit log',
    'perms.module_backups': 'Database backups',
    'perms.module_bank_accounts': 'Bank accounts',
    'perms.module_orders': 'Payments & orders',
    'perms.module_permissions': 'Roles & permissions',
    'perms.module_raffles': 'Raffles',
    'perms.module_registration_requests': 'Registration requests',
    'perms.module_users': 'Users',
    'perms.saved_success': 'Role permissions updated successfully.',
    'perms.superadmin_lock_hint': 'Core superadmin permissions remain protected.',
    'perms.title': 'Roles & permissions',
    'requests.action_approve': 'Approve',
    'requests.action_reject': 'Reject',
    'requests.approved_success': 'Request approved and user created.',
    'requests.col_date': 'Date',
    'requests.col_email': 'Email',
    'requests.col_ip': 'IP',
    'requests.col_status': 'Status',
    'requests.col_username': 'Username',
    'requests.empty_desc': 'No registration requests found.',
    'requests.empty_title': 'No requests',
    'requests.error_load': 'Failed to load registration requests.',
    'requests.field_initial_role': 'Initial role upon approval',
    'requests.field_reject_note': 'Rejection note (optional)',
    'requests.modal_approve_desc': 'Choose the initial role for "{username}".',
    'requests.modal_approve_title': 'Approve request',
    'requests.modal_reject_desc': 'Reject access request for "{username}"?',
    'requests.modal_reject_title': 'Reject request',
    'requests.rejected_success': 'Request rejected.',
    'requests.status_approved': 'Approved',
    'requests.status_pending': 'Pending',
    'requests.status_rejected': 'Rejected',
    'requests.tab_label': 'Requests',
    'users.col_created': 'Created',
    'users.col_email': 'Email',
    'users.col_role': 'Role',
    'users.col_status': 'Status',
    'users.col_username': 'Username',
    'users.empty_desc': 'No users found.',
    'users.empty_title': 'No users',
    'users.error_load': 'Failed to load users.',
    'users.error_save': 'Failed to update user.',
    'users.error_self_modify': 'You cannot modify your own role or disable your own account.',
    'users.field_role': 'Role',
    'users.field_status': 'Account status',
    'users.modal_edit_desc': 'Update role or account status for "{username}".',
    'users.modal_edit_title': 'Edit user',
    'users.status_active': 'Active',
    'users.status_disabled': 'Disabled',
    'users.status_suspended': 'Suspended',
    'users.tab_label': 'Users',
    'users.title': 'Users & requests',
    'users.updated_success': 'User updated successfully.',
  },
};

const ERROR_CODE_MAP = {
  ACCOUNT_INACTIVE: 'auth.error_account_inactive',
  API_URL_MISSING: 'auth.error_api_url_missing',
  BACKUP_IN_PROGRESS: 'backups.error_in_progress',
  CONNECTION_ERROR: 'auth.error_connection',
  CUTOFF_AFTER_END: 'raffles.error_cutoff_after_end',
  EMAIL_TAKEN: 'auth.error_email_taken',
  FORBIDDEN: 'auth.error_forbidden',
  INVALID_CREDENTIALS: 'auth.error_invalid_credentials',
  INVALID_DATES: 'raffles.error_dates_required',
  INVALID_EMAIL: 'auth.error_invalid_email',
  INVALID_MAIN_PHOTO: 'raffles.error_invalid_photo_url',
  INVALID_MIN_PAID_PERCENT: 'raffles.error_invalid_min_paid',
  INVALID_NAME: 'raffles.error_invalid_name',
  INVALID_PASSWORD: 'auth.error_invalid_password',
  INVALID_PHOTO_FILE: 'raffles.error_photo_upload',
  INVALID_SECONDARY_PHOTOS: 'raffles.error_invalid_photo_url',
  INVALID_TICKET_COUNT: 'raffles.error_invalid_tickets',
  INVALID_TICKET_PRICE: 'raffles.error_invalid_price',
  INVALID_USERNAME: 'auth.error_invalid_username',
  MISSING_CREDENTIALS: 'auth.login_fields_required',
  NO_ELIGIBLE_TICKETS: 'draw.error_no_eligible',
  PHOTO_TOO_LARGE: 'raffles.error_photo_too_large',
  RAFFLE_HAS_PAID_ORDERS: 'raffles.error_has_paid_orders',
  REQUEST_ALREADY_PENDING: 'auth.error_request_already_pending',
  REQUEST_PENDING: 'auth.error_request_pending',
  REQUEST_REJECTED: 'auth.error_request_rejected',
  SELF_MODIFY_BLOCKED: 'users.error_self_modify',
  SESSION_EXPIRED: 'auth.error_session_expired',
  TICKET_NOT_PAID: 'draw.error_ticket_not_paid',
  UNAUTHORIZED: 'auth.error_session_expired',
  USERNAME_TAKEN: 'auth.error_username_taken',
};

const i18n = {
  lang: 'es',
  t(key, params) {
    const dict = TRANSLATIONS[this.lang] || TRANSLATIONS.es;
    let text = dict[key] || key;
    if (params) {
      Object.keys(params).forEach((paramKey) => {
        text = text.replace(new RegExp(`\\{${paramKey}\\}`, 'g'), String(params[paramKey]));
      });
    }
    return text;
  },
};

window.i18n = i18n;

const ICON_ADD = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M440-440H200v-80h240v-240h80v240h240v80H520v240h-80v-240Z"/></svg>';
const ICON_ARROW_BACK = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="m313-440 224 224-57 56-320-320 320-320 57 56-224 224h487v80H313Z"/></svg>';
const ICON_AUTO_FIX = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="m800-720-40-88-88-40 88-40 40-88 40 88 88 40-88 40-40 88Zm-360-80-40-88-88-40 88-40 40-88 40 88 88 40-88 40-40 88Zm360 440-40-88-88-40 88-40 40-88 40 88 88 40-88 40-40 88ZM177-120l-57-57q-11-11-11-28t11-28l484-484q11-11 28-11t28 11l57 57q11 11 11 28t-11 28L233-120q-11 11-28 11t-28-11Zm456-483-56-56-399 399 56 56 399-399Z"/></svg>';
const ICON_BANK = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M200-280v-280h80v280h-80Zm240 0v-280h80v280h-80ZM80-120v-80h800v80H80Zm600-160v-280h80v280h-80ZM80-640v-80l400-200 400 200v80H80Z"/></svg>';
const ICON_CHEVRON_LEFT = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M560-240 320-480l240-240 56 56-184 184 184 184-56 56Z"/></svg>';
const ICON_DOCK_TO_RIGHT = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h560q33 0 56.5 23.5T840-760v560q0 33-23.5 56.5T760-120H200Zm280-80h280v-560H480v560Zm-80 0v-560H200v560h200Z"/></svg>';
const ICON_EXPAND_MORE = '<svg class="component-icon component-dropdown__trigger-chevron" viewBox="0 -960 960 960" aria-hidden="true"><path d="M480-344 240-584l56-56 184 184 184-184 56 56-240 240Z"/></svg>';
const ICON_PAYMENTS = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M560-440q-50 0-85-35t-35-85q0-50 35-85t85-35q50 0 85 35t35 85q0 50-35 85t-85 35ZM280-320q-33 0-56.5-23.5T200-400v-320q0-33 23.5-56.5T280-800h560q33 0 56.5 23.5T920-720v320q0 33-23.5 56.5T840-320H280Zm80-80h400q0-33 23.5-56.5T840-480v-160q-33 0-56.5-23.5T760-720H360q0 33-23.5 56.5T280-640v160q33 0 56.5 23.5T360-400ZM120-160q-33 0-56.5-23.5T40-240v-440h80v440h680v80H120Z"/></svg>';
const ICON_TROPHY = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M280-120v-80h160v-124q-49-11-87.5-41.5T296-442q-75-9-125.5-65.5T120-640v-40q0-33 23.5-56.5T200-760h80v-80h400v80h80q33 0 56.5 23.5T840-680v40q0 76-50.5 132.5T664-442q-18 46-56.5 76.5T520-324v124h160v80H280Zm0-408v-152h-80v40q0 38 22 68.5t58 43.5Zm200 128q50 0 85-35t35-85v-240H360v240q0 50 35 85t85 35Zm200-128q36-13 58-43.5t22-68.5v-40h-80v152Z"/></svg>';
const ICON_CLOSE = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="m256-200-56-56 224-224-224-224 56-56 224 224 224-224 56 56-224 224 224 224-56 56-224-224-224 224Z"/></svg>';
const ICON_DELETE = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M280-120q-33 0-56.5-23.5T200-200v-520h-40v-80h200v-40h240v40h200v80h-40v520q0 33-23.5 56.5T680-120H280Zm400-600H280v520h400v-520ZM360-280h80v-360h-80v360Zm160 0h80v-360h-80v360Z"/></svg>';
const ICON_EDIT = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M200-200h57l391-391-57-57-391 391v57Zm-80 80v-170l528-527q12-11 26.5-17t30.5-6q16 0 31 6t26 18l55 56q12 11 17.5 26t5.5 30q0 16-5.5 30.5T817-647L290-120H120Zm640-584-56-56 56 56Zm-141 85-28-29 57 57-29-28Z"/></svg>';
const ICON_LOGOUT = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h280v80H200v560h280v80H200Zm440-160-55-58 102-102H360v-80h327L585-622l55-58 200 200-200 200Z"/></svg>';
const ICON_REFRESH = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M480-160q-134 0-227-93t-93-227q0-134 93-227t227-93q69 0 132 28.5T720-690v-110h80v280H520v-80h168q-32-56-87.5-88T480-720q-100 0-170 70t-70 170q0 100 70 170t170 70q77 0 139-44t87-116h84q-28 106-114 173t-196 67Z"/></svg>';
const ICON_SEARCH = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M784-120 532-372q-30 24-69 38t-83 14q-109 0-184.5-75.5T120-580q0-109 75.5-184.5T380-840q109 0 184.5 75.5T640-580q0 44-14 83t-38 69l252 252-56 56ZM380-400q75 0 127.5-52.5T560-580q0-75-52.5-127.5T380-760q-75 0-127.5 52.5T200-580q0 75 52.5 127.5T380-400Z"/></svg>';
const ICON_TICKET = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M160-160q-33 0-56.5-23.5T80-240v-160q33 0 56.5-23.5T160-480q0-33-23.5-56.5T80-560v-160q0-33 23.5-56.5T160-800h640q33 0 56.5 23.5T880-720v160q-33 0-56.5 23.5T800-480q0 33 23.5 56.5T880-400v160q0 33-23.5 56.5T800-160H160Zm0-80h640v-99q-35-20-57.5-56T720-480q0-49 22.5-85t57.5-56v-99H160v99q35 20 57.5 56T240-480q0 49-22.5 85T160-339v99Z"/></svg>';
const ICON_UPLOAD = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M440-320v-326L336-542l-56-58 200-200 200 200-56 58-104-104v326h-80ZM240-160q-33 0-56.5-23.5T160-240v-120h80v120h480v-120h80v120q0 33-23.5 56.5T720-160H240Z"/></svg>';
const ICON_BACKUP = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M260-160q-91 0-155.5-63T40-377q0-78 47-139t123-78q25-92 100-149t170-57q117 0 198.5 81.5T760-520q69 8 114.5 59.5T920-340q0 75-52.5 127.5T740-160H260Zm0-80h480q42 0 71-29t29-71q0-42-29-71t-71-29h-60v-80q0-83-58.5-141.5T480-720q-83 0-141.5 58.5T280-520h-20q-58 0-99 41t-41 99q0 58 41 99t99 41Zm220-160Zm0-120-160 160 56 56 64-62v166h80v-166l64 62 56-56-160-160Z"/></svg>';
const ICON_DOWNLOAD = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M480-320 280-520l56-58 104 104v-326h80v326l104-104 56 58-200 200ZM240-160q-33 0-56.5-23.5T160-240v-120h80v120h480v-120h80v120q0 33-23.5 56.5T720-160H240Z"/></svg>';
const ICON_SCHEDULE = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="m612-292 56-56-148-148v-184h-80v216l172 172ZM480-80q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q133 0 226.5-93.5T800-480q0-133-93.5-226.5T480-800q-133 0-226.5 93.5T160-480q0 133 93.5 226.5T480-160Z"/></svg>';
const ICON_HISTORY = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M480-120q-138 0-240.5-91.5T122-440h82q14 104 92.5 172T480-200q117 0 198.5-81.5T760-480q0-117-81.5-198.5T480-760q-69 0-129 32t-101 88h110v80H120v-240h80v94q51-64 124.5-99T480-840q75 0 140.5 28.5t114 77q48.5 48.5 77 114T840-480q0 75-28.5 140.5t-77 114q-48.5 48.5-114 77T480-120Zm112-192L440-464v-216h80v184l128 128-56 56Z"/></svg>';
const ICON_SHIELD = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M480-80q-139-35-229.5-159.5T160-516v-244l320-120 320 120v244q0 152-90.5 276.5T480-80Zm0-84q104-33 172-132t68-220v-189l-240-90-240 90v189q0 121 68 220t172 132Zm0-316Z"/></svg>';
const ICON_USERS = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M40-160v-112q0-34 17.5-62.5T104-378q62-31 126-46.5T360-440q66 0 130 15.5T616-378q29 15 46.5 43.5T680-272v112H40Zm720 0v-120q0-44-24.5-84.5T666-434q51 6 96 20.5t84 35.5q36 20 55 44.5t19 53.5v120H760ZM360-480q-66 0-113-47t-47-113q0-66 47-113t113-47q66 0 113 47t47 113q0 66-47 113t-113 47Zm400-160q0 66-47 113t-113 47q-11 0-28-2.5t-28-5.5q27-32 41.5-71t14.5-81q0-42-14.5-81T604-792q14-5 28-6.5t28-1.5q66 0 113 47t47 113ZM120-240h480v-32q0-11-5.5-20T580-306q-54-27-109-40.5T360-360q-56 0-111 13.5T140-306q-9 5-14.5 14t-5.5 20v32Zm240-320q33 0 56.5-23.5T440-640q0-33-23.5-56.5T360-720q-33 0-56.5 23.5T280-640q0 33 23.5 56.5T360-560Z"/></svg>';
const ICON_VISIBILITY = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M480-320q75 0 127.5-52.5T660-500q0-75-52.5-127.5T480-680q-75 0-127.5 52.5T300-500q0 75 52.5 127.5T480-320Zm0-72q-45 0-76.5-31.5T372-500q0-45 31.5-76.5T480-608q45 0 76.5 31.5T588-500q0 45-31.5 76.5T480-392Zm0 192q-146 0-266-81.5T40-500q54-137 174-218.5T480-800q146 0 266 81.5T920-500q-54 137-174 218.5T480-200Z"/></svg>';
const ICON_VISIBILITY_OFF = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="m644-428-58-58q9-47-27-88t-93-32l-58-58q17-8 34.5-12t37.5-4q75 0 127.5 52.5T660-500q0 20-4 37.5T644-428Zm128 126-58-56q38-29 67.5-63.5T832-500q-50-101-143.5-160.5T480-720q-29 0-57 4t-55 12l-62-62q41-17 84-25.5t90-8.5q151 0 269 83.5T920-500q-23 59-60.5 109.5T772-302Zm20 246L624-222q-35 11-70.5 16.5T480-200q-151 0-269-83.5T40-500q21-53 53-98.5t73-81.5L56-792l56-56 736 736-56 56ZM222-624q-29 26-53 57t-41 67q50 101 143.5 160.5T480-280q20 0 39-2.5t39-5.5l-36-38q-11 3-21 4.5t-21 1.5q-75 0-127.5-52.5T300-500q0-11 1.5-21t4.5-21l-84-82Z"/></svg>';

let activeSessionUser = null;
let activeAuthToken = '';
let activeUserPermissions = new Set();
let ipcCounter = 0;
const pendingIpcRequests = new Map();

function hasPerm(code) {
  return activeUserPermissions.has(code);
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function resolveApiErrorMessage(res, fallbackKey = 'auth.error_generic') {
  const mappedKey = res && res.code ? ERROR_CODE_MAP[res.code] : null;
  if (mappedKey) return i18n.t(mappedKey);
  if (res && res.error) return res.error;
  return i18n.t(fallbackKey);
}

const DEFAULT_SESSION_TTL_SECONDS = 90 * 24 * 60 * 60;
const AVATAR_GRADIENT_PALETTES = [
  ['#1e293b', '#0f172a'],
  ['#3b82f6', '#1d4ed8'],
  ['#6366f1', '#4338ca'],
  ['#8b5cf6', '#6d28d9'],
  ['#ec4899', '#be185d'],
  ['#059669', '#047857'],
  ['#d97706', '#b45309'],
  ['#0891b2', '#0e7490'],
  ['#475569', '#334155'],
  ['#18181b', '#27272a'],
];

function getAvatarDataUri(name, sizeInput = 80) {
  const clean = String(name || '').trim().replace(/^[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑ]+/, '');
  const initial = clean ? clean.charAt(0).toUpperCase() : 'U';
  let hash = 0;
  const seed = String(name || 'User');
  for (let i = 0; i < seed.length; i++) {
    hash = (hash << 5) - hash + seed.charCodeAt(i);
    hash |= 0;
  }
  const absHash = Math.abs(hash);
  const [color1, color2] = AVATAR_GRADIENT_PALETTES[absHash % AVATAR_GRADIENT_PALETTES.length];
  const size = Math.min(Math.max(Number(sizeInput) || 80, 32), 256);
  const fontSize = Math.round(size * 0.44);
  const safeInitial = initial
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}"><defs><linearGradient id="av-${absHash}" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="${color1}"/><stop offset="100%" stop-color="${color2}"/></linearGradient></defs><rect width="${size}" height="${size}" rx="${size / 2}" fill="url(#av-${absHash})"/><text x="50%" y="53%" text-anchor="middle" dominant-baseline="middle" font-family="'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="${fontSize}" font-weight="600" fill="#ffffff" letter-spacing="-0.5">${safeInitial}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function desktopIpcCall(payload) {
  return new Promise((resolve) => {
    if (!window.ipc || typeof window.ipc.postMessage !== 'function') {
      resolve({ code: 'CONNECTION_ERROR', ok: false });
      return;
    }
    const requestId = `req_${++ipcCounter}_${Date.now()}`;
    pendingIpcRequests.set(requestId, resolve);
    window.ipc.postMessage(
      JSON.stringify({
        ...payload,
        request_id: requestId,
      })
    );
  });
}

function desktopApi(method, path, body = undefined) {
  return desktopIpcCall({
    body: body !== undefined ? body : null,
    method,
    path,
    token: activeAuthToken || null,
  });
}

function desktopSessionLoad() {
  return desktopIpcCall({ action: 'session_load' });
}

function desktopSessionSave(token, expiresInSeconds = DEFAULT_SESSION_TTL_SECONDS) {
  const ttlSec = Number(expiresInSeconds) > 0 ? Number(expiresInSeconds) : DEFAULT_SESSION_TTL_SECONDS;
  return desktopIpcCall({
    action: 'session_save',
    expires_at_ms: Date.now() + ttlSec * 1000,
    token,
  });
}

function desktopSessionClear() {
  return desktopIpcCall({ action: 'session_clear' });
}

window.__onDesktopApiResponse = function handleDesktopApiResponse(requestId, payload) {
  const resolver = pendingIpcRequests.get(requestId);
  if (!resolver) return;
  pendingIpcRequests.delete(requestId);
  resolver(payload || { code: 'CONNECTION_ERROR', ok: false });
};

function generateRandomUsername() {
  const adjectives = ['creative', 'bright', 'swift', 'zen', 'cosmic', 'smart', 'amber', 'silver', 'nova', 'solar'];
  const nouns = ['aurora', 'fox', 'lynx', 'pixel', 'wave', 'coder', 'stream', 'pulse', 'orbit', 'spark'];
  const adj = adjectives[Math.floor(Math.random() * adjectives.length)];
  const noun = nouns[Math.floor(Math.random() * nouns.length)];
  const num = Math.floor(Math.random() * 90) + 10;
  return `${adj}_${noun}${num}`;
}

function setupPasswordToggle(btn, input) {
  if (!btn || !input) return;
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    const isPassword = input.type === 'password';
    input.type = isPassword ? 'text' : 'password';
    btn.innerHTML = isPassword ? ICON_VISIBILITY_OFF : ICON_VISIBILITY;
  });
}

const activeDesktopDropdownClosers = new Set();

function renderDropdownFieldHtml({ dataRef, label, options, selectedValue }) {
  const activeOpt = options.find((o) => o.value === selectedValue) || options[0] || { label: '', value: '' };
  const itemsHtml = options
    .map(
      (opt) => `
        <button type="button" class="component-menu__item${opt.value === activeOpt.value ? ' is-active' : ''}" data-value="${escapeHtml(opt.value)}">
          <span class="component-menu__item-text">${escapeHtml(opt.label)}</span>
        </button>
      `
    )
    .join('');

  return `
    <div class="component-dropdown component-dropdown--w-full" data-ref="${escapeHtml(dataRef)}" data-selected-value="${escapeHtml(activeOpt.value)}">
      <button type="button" class="component-dropdown__trigger component-dropdown__trigger--h55" data-ref="${escapeHtml(dataRef)}-trigger" aria-label="${escapeHtml(label)}">
        <div class="component-dropdown__trigger-stack">
          <span class="component-dropdown__trigger-caption">${escapeHtml(label)}</span>
          <span class="component-dropdown__trigger-text" data-ref="${escapeHtml(dataRef)}-text">${escapeHtml(activeOpt.label)}</span>
        </div>
        ${ICON_EXPAND_MORE}
      </button>
      <div class="component-menu component-menu--dropdown" data-ref="${escapeHtml(dataRef)}-menu">
        <div class="component-menu__list component-menu__list--scrollable">${itemsHtml}</div>
      </div>
    </div>
  `;
}

function setupDesktopDropdown(wrapper, onSelect) {
  if (!wrapper) return { destroy() {}, getValue: () => '' };
  const trigger = wrapper.querySelector('.component-dropdown__trigger');
  const menu = wrapper.querySelector('.component-menu--dropdown');
  const textEl = wrapper.querySelector('.component-dropdown__trigger-text');
  let isOpen = false;

  const clearPos = () => {
    if (!menu) return;
    menu.style.removeProperty('position');
    menu.style.removeProperty('top');
    menu.style.removeProperty('bottom');
    menu.style.removeProperty('left');
    menu.style.removeProperty('right');
    menu.style.removeProperty('width');
    menu.style.removeProperty('min-width');
  };

  const close = () => {
    if (!isOpen) return;
    isOpen = false;
    wrapper.classList.remove('is-open');
    trigger?.classList.remove('is-open');
    menu?.classList.remove('is-open');
    clearPos();
  };

  activeDesktopDropdownClosers.add(close);

  const open = () => {
    activeDesktopDropdownClosers.forEach((fn) => {
      if (fn !== close) fn();
    });
    isOpen = true;
    wrapper.classList.add('is-open');
    trigger?.classList.add('is-open');
    menu?.classList.add('is-open');
    if (menu && trigger && wrapper.closest('.component-modal-card')) {
      const rect = trigger.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom - 16;
      const spaceAbove = rect.top - 16;
      const estHeight = Math.min(250, menu.scrollHeight || 180);
      const openUpward = spaceBelow < estHeight && spaceAbove > spaceBelow;
      menu.style.position = 'fixed';
      menu.style.left = `${Math.round(rect.left)}px`;
      menu.style.right = 'auto';
      menu.style.width = `${Math.round(rect.width)}px`;
      menu.style.minWidth = `${Math.round(rect.width)}px`;
      if (openUpward) {
        menu.style.top = 'auto';
        menu.style.bottom = `${Math.round(window.innerHeight - rect.top + 6)}px`;
      } else {
        menu.style.bottom = 'auto';
        menu.style.top = `${Math.round(rect.bottom + 6)}px`;
      }
    }
  };

  const onTriggerClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (isOpen) close();
    else open();
  };

  const onMenuClick = (e) => {
    const item = e.target?.closest('.component-menu__item[data-value]');
    if (!item || !menu?.contains(item)) return;
    e.preventDefault();
    const val = item.getAttribute('data-value') || '';
    const label = item.querySelector('.component-menu__item-text')?.textContent || item.textContent || '';
    wrapper.setAttribute('data-selected-value', val);
    menu.querySelectorAll('.component-menu__item').forEach((mi) => mi.classList.remove('is-active'));
    item.classList.add('is-active');
    if (textEl) textEl.textContent = label.trim();
    close();
    if (typeof onSelect === 'function') onSelect(val);
  };

  const onDocClick = (e) => {
    if (!wrapper.isConnected) {
      destroy();
      return;
    }
    if (isOpen && !wrapper.contains(e.target) && !menu?.contains(e.target)) {
      close();
    }
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape' && isOpen) {
      e.stopPropagation();
      close();
    }
  };

  trigger?.addEventListener('click', onTriggerClick);
  menu?.addEventListener('click', onMenuClick);
  document.addEventListener('click', onDocClick);
  document.addEventListener('keydown', onKeyDown, true);

  const destroy = () => {
    activeDesktopDropdownClosers.delete(close);
    close();
    trigger?.removeEventListener('click', onTriggerClick);
    menu?.removeEventListener('click', onMenuClick);
    document.removeEventListener('click', onDocClick);
    document.removeEventListener('keydown', onKeyDown, true);
  };

  return {
    destroy,
    getValue: () => wrapper.getAttribute('data-selected-value') || '',
  };
}

function parseUtcDate(raw) {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  const normalized = trimmed.includes('T') ? trimmed : trimmed.replace(' ', 'T');
  const parsed = new Date(hasZone ? normalized : `${normalized}Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function localDateTimeToUtcIso(raw) {
  if (!raw) return '';
  const trimmed = String(raw).trim();
  if (!trimmed) return '';
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return trimmed;
  return parsed.toISOString();
}

function formatDateTimeDisplay(raw) {
  if (!raw) return '—';
  const parsed = parseUtcDate(raw);
  if (!parsed) return String(raw);
  try {
    return parsed.toLocaleString(i18n.lang, {
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return String(raw);
  }
}

function toDateTimeLocalValue(raw) {
  if (!raw) return '';
  const parsed = parseUtcDate(raw);
  if (!parsed) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}T${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`;
}

function formatPrice(amount, currency) {
  const numeric = Number(amount || 0);
  try {
    return new Intl.NumberFormat(i18n.lang, {
      currency: currency || 'MXN',
      style: 'currency',
    }).format(numeric);
  } catch {
    return `${numeric.toFixed(2)} ${currency || 'MXN'}`;
  }
}

function getStatusBadgeClass(status) {
  if (status === 'active') return 'component-badge--success';
  if (status === 'draft' || status === 'rescheduled') return 'component-badge--warning';
  if (status === 'closed') return 'component-badge--danger';
  return '';
}

function handleSessionExpiredIfNeeded(res) {
  if (res && (res.code === 'SESSION_EXPIRED' || res.code === 'UNAUTHORIZED' || res.code === 'ACCOUNT_INACTIVE')) {
    activeSessionUser = null;
    activeAuthToken = '';
    activeUserPermissions = new Set();
    void desktopSessionClear();
    window.closeAllModals?.();
    window.toast?.error(resolveApiErrorMessage(res));
    renderAuthView('login');
    return true;
  }
  return false;
}

function renderAuthView(mode = 'login') {
  const appRoot = document.querySelector('[data-ref="app-root"]');
  if (!appRoot) return;

  const isRegister = mode === 'register';
  const submitLabel = isRegister ? i18n.t('auth.submit_register') : i18n.t('auth.submit_login');

  appRoot.innerHTML = `
    <div class="component-container component-container--auth" data-ref="auth-shell">
      <div class="component-brand" data-ref="auth-brand">
        <img class="component-brand__img" data-ref="logo-img" width="211" height="38" alt="${escapeHtml(i18n.t('auth.brand_alt'))}" src="/logo.svg" />
      </div>
      <div class="component-card component-card--auth" data-ref="auth-card">
        <div class="component-card__header" data-ref="auth-header">
          <h1 class="component-card__title" data-ref="auth-title">${escapeHtml(isRegister ? i18n.t('auth.register_title') : i18n.t('auth.login_title'))}</h1>
          <p class="component-card__subtitle" data-ref="auth-subtitle">${escapeHtml(isRegister ? i18n.t('auth.register_subtitle') : i18n.t('auth.login_subtitle'))}</p>
        </div>
        <form class="component-card__body" data-ref="auth-form" novalidate>
          ${isRegister ? `
            <label class="component-field" data-ref="field-register-username">
              <input class="component-field__input component-field__input--has-action" data-ref="input-username" type="text" maxlength="50" placeholder=" " autocomplete="username" />
              <span class="component-field__label" data-ref="label-username">${escapeHtml(i18n.t('auth.username'))}</span>
              <button type="button" class="component-field__action" data-ref="btn-random-username" aria-label="${escapeHtml(i18n.t('auth.random_username'))}" title="${escapeHtml(i18n.t('auth.random_username'))}">
                ${ICON_AUTO_FIX}
              </button>
            </label>
          ` : ''}
          <label class="component-field" data-ref="field-auth-email">
            <input class="component-field__input" data-ref="input-email" type="email" maxlength="254" placeholder=" " autocomplete="email" />
            <span class="component-field__label" data-ref="label-email">${escapeHtml(i18n.t('auth.email'))}</span>
          </label>
          <label class="component-field" data-ref="field-auth-password">
            <input class="component-field__input component-field__input--has-action" data-ref="input-password" type="password" maxlength="128" placeholder=" " autocomplete="${isRegister ? 'new-password' : 'current-password'}" />
            <span class="component-field__label" data-ref="label-password">${escapeHtml(i18n.t('auth.password'))}</span>
            <button type="button" class="component-field__action" data-ref="btn-toggle-password" aria-label="${escapeHtml(i18n.t('auth.cancel_password_toggle'))}">
              ${ICON_VISIBILITY}
            </button>
          </label>
          <button type="submit" class="component-button component-button--h55 component-button--black component-button--w-full" data-ref="btn-submit-auth">
            ${escapeHtml(submitLabel)}
          </button>
          <div class="component-banner component-banner--danger is-hidden" data-ref="auth-error"></div>
          <div class="component-banner component-banner--success is-hidden" data-ref="auth-success"></div>
          <p class="component-note" data-ref="auth-footer">
            <span>${escapeHtml(isRegister ? i18n.t('auth.have_account') : i18n.t('auth.no_account'))}</span>
            <button type="button" class="component-link" data-ref="link-switch-mode">${escapeHtml(isRegister ? i18n.t('auth.login_title') : i18n.t('auth.create_account'))}</button>
          </p>
        </form>
      </div>
    </div>
  `;

  const form = appRoot.querySelector('[data-ref="auth-form"]');
  const usernameInput = appRoot.querySelector('[data-ref="input-username"]');
  const emailInput = appRoot.querySelector('[data-ref="input-email"]');
  const passwordInput = appRoot.querySelector('[data-ref="input-password"]');
  const toggleBtn = appRoot.querySelector('[data-ref="btn-toggle-password"]');
  const randomBtn = appRoot.querySelector('[data-ref="btn-random-username"]');
  const submitBtn = appRoot.querySelector('[data-ref="btn-submit-auth"]');
  const switchLink = appRoot.querySelector('[data-ref="link-switch-mode"]');
  const errorBanner = appRoot.querySelector('[data-ref="auth-error"]');
  const successBanner = appRoot.querySelector('[data-ref="auth-success"]');

  let submitting = false;

  const setLoading = (loading) => {
    submitting = loading;
    if (!submitBtn) return;
    submitBtn.disabled = loading;
    if (loading) {
      submitBtn.innerHTML = '<span class="component-spinner" data-ref="btn-spinner" aria-hidden="true"></span>';
    } else {
      submitBtn.textContent = submitLabel;
    }
  };

  const showError = (msg) => {
    successBanner?.classList.add('is-hidden');
    if (errorBanner) {
      errorBanner.textContent = msg;
      errorBanner.classList.remove('is-hidden');
    }
  };

  const showSuccess = (msg) => {
    errorBanner?.classList.add('is-hidden');
    if (successBanner) {
      successBanner.textContent = msg;
      successBanner.classList.remove('is-hidden');
    }
  };

  setupPasswordToggle(toggleBtn, passwordInput);

  if (randomBtn && usernameInput) {
    randomBtn.addEventListener('click', (e) => {
      e.preventDefault();
      usernameInput.value = generateRandomUsername();
      usernameInput.focus();
    });
  }

  const switchTo = isRegister ? 'login' : 'register';
  switchLink?.addEventListener('click', () => {
    if (!submitting) renderAuthView(switchTo);
  });

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (submitting) return;
    errorBanner?.classList.add('is-hidden');
    successBanner?.classList.add('is-hidden');

    const email = (emailInput?.value || '').trim();
    const password = passwordInput?.value || '';
    const username = (usernameInput?.value || '').trim();

    if (isRegister) {
      if (!username || !email || !password) {
        showError(i18n.t('auth.register_fields_required'));
        return;
      }
      if (password.length < 8) {
        showError(i18n.t('auth.error_invalid_password'));
        return;
      }
    } else if (!email || !password) {
      showError(i18n.t('auth.login_fields_required'));
      return;
    }

    setLoading(true);
    try {
      const endpoint = isRegister ? '/api/auth/register' : '/api/auth/login';
      const payload = isRegister ? { email, password, username } : { email, password };
      const res = await desktopApi('POST', endpoint, payload);

      if (res.ok && res.pending) {
        form.reset();
        const msg = i18n.t('auth.register_request_sent');
        showSuccess(msg);
        window.toast?.success(msg);
        return;
      }

      if (res.ok && res.user && res.token) {
        activeSessionUser = res.user;
        activeAuthToken = res.token;
        activeUserPermissions = new Set(Array.isArray(res.permissions) ? res.permissions : []);
        await desktopSessionSave(res.token, res.expires_in_seconds || DEFAULT_SESSION_TTL_SECONDS);
        const roleLabel = i18n.t(`roles.${res.user.role || 'moderator'}`);
        window.toast?.success(i18n.t('app.welcome', { role: roleLabel, username: res.user.username }));
        void renderRafflesWorkspace();
        return;
      }

      showError(resolveApiErrorMessage(res));
    } finally {
      setLoading(false);
    }
  });
}

async function renderRafflesWorkspace() {
  const appRoot = document.querySelector('[data-ref="app-root"]');
  if (!appRoot || !activeSessionUser) return;

  const roleLabel = i18n.t(`roles.${activeSessionUser.role || 'moderator'}`);
  const avatarTier = activeSessionUser.role === 'superadmin' || activeSessionUser.role === 'admin' ? 'pro' : 'free';
  const avatarSrc = getAvatarDataUri(activeSessionUser.username || activeSessionUser.email || 'User', 80);
  const canViewBanks = hasPerm('bank_accounts.read');
  const canViewUsers = hasPerm('users.read') || hasPerm('registration_requests.read');
  const canViewPermissions = hasPerm('permissions.read');
  const canViewAudit = hasPerm('audit.read');
  const canViewBackups = hasPerm('backups.read');
  const canCreateRaffle = hasPerm('raffles.create');
  const canEditRaffle = hasPerm('raffles.update');
  const canDeleteRaffle = hasPerm('raffles.delete');
  const canViewOrders = hasPerm('orders.read');
  const canDrawWinner = hasPerm('raffles.draw_winner');
  const canCreateBank = hasPerm('bank_accounts.create');

  appRoot.innerHTML = `
    <div class="component-layout" data-ref="app-layout">
      <div class="component-nav" data-ref="sidebar" aria-label="${escapeHtml(i18n.t('nav.aria_nav'))}">
        <div class="component-rail" data-ref="layout-rail">
          <div class="component-rail__top" data-ref="rail-top">
            <div class="component-rail__section" data-ref="rail-top-default">
              <div class="component-rail__item" data-ref="rail-item-drawer">
                <button type="button" class="component-button component-button--h40 component-button--icon-only component-rail__btn component-rail__btn--toggle" data-ref="btn-toggle-drawer" title="${escapeHtml(i18n.t('nav.toggle_drawer'))}" aria-label="${escapeHtml(i18n.t('nav.toggle_drawer'))}">
                  ${ICON_DOCK_TO_RIGHT}
                </button>
                <span class="component-rail__label">${escapeHtml(i18n.t('nav.menu'))}</span>
              </div>
            </div>
          </div>

          <hr class="component-divider" data-ref="rail-divider" />

          <div class="component-rail__center" data-ref="rail-center">
            <div class="component-rail__section" data-ref="rail-center-default">
              <div class="component-rail__item is-active" data-ref="rail-item-raffles">
                <button type="button" class="component-button component-button--h40 component-button--icon-only component-rail__btn" data-ref="btn-rail-raffles" title="${escapeHtml(i18n.t('app.tab_raffles'))}" aria-label="${escapeHtml(i18n.t('app.tab_raffles'))}">
                  ${ICON_TICKET}
                </button>
                <span class="component-rail__label">${escapeHtml(i18n.t('nav.raffles'))}</span>
              </div>

              <div class="component-rail__item${canViewBanks ? '' : ' is-hidden'}" data-ref="rail-item-banks">
                <button type="button" class="component-button component-button--h40 component-button--icon-only component-rail__btn" data-ref="btn-rail-banks" title="${escapeHtml(i18n.t('app.tab_bank_accounts'))}" aria-label="${escapeHtml(i18n.t('app.tab_bank_accounts'))}">
                  ${ICON_BANK}
                </button>
                <span class="component-rail__label">${escapeHtml(i18n.t('nav.banks'))}</span>
              </div>

              <div class="component-rail__item${canViewUsers ? '' : ' is-hidden'}" data-ref="rail-item-users">
                <button type="button" class="component-button component-button--h40 component-button--icon-only component-rail__btn" data-ref="btn-rail-users" title="${escapeHtml(i18n.t('app.tab_users'))}" aria-label="${escapeHtml(i18n.t('app.tab_users'))}">
                  ${ICON_USERS}
                </button>
                <span class="component-rail__label">${escapeHtml(i18n.t('nav.users'))}</span>
              </div>

              <div class="component-rail__item${canViewPermissions ? '' : ' is-hidden'}" data-ref="rail-item-permissions">
                <button type="button" class="component-button component-button--h40 component-button--icon-only component-rail__btn" data-ref="btn-rail-permissions" title="${escapeHtml(i18n.t('app.tab_permissions'))}" aria-label="${escapeHtml(i18n.t('app.tab_permissions'))}">
                  ${ICON_SHIELD}
                </button>
                <span class="component-rail__label">${escapeHtml(i18n.t('nav.permissions'))}</span>
              </div>

              <div class="component-rail__item${canViewAudit ? '' : ' is-hidden'}" data-ref="rail-item-audit">
                <button type="button" class="component-button component-button--h40 component-button--icon-only component-rail__btn" data-ref="btn-rail-audit" title="${escapeHtml(i18n.t('app.tab_audit'))}" aria-label="${escapeHtml(i18n.t('app.tab_audit'))}">
                  ${ICON_HISTORY}
                </button>
                <span class="component-rail__label">${escapeHtml(i18n.t('nav.audit'))}</span>
              </div>

              <div class="component-rail__item${canViewBackups ? '' : ' is-hidden'}" data-ref="rail-item-backups">
                <button type="button" class="component-button component-button--h40 component-button--icon-only component-rail__btn" data-ref="btn-rail-backups" title="${escapeHtml(i18n.t('app.tab_backups'))}" aria-label="${escapeHtml(i18n.t('app.tab_backups'))}">
                  ${ICON_BACKUP}
                </button>
                <span class="component-rail__label">${escapeHtml(i18n.t('nav.backups'))}</span>
              </div>
            </div>
          </div>

          <div class="component-rail__bottom" data-ref="rail-bottom">
            <div class="component-rail__user-box" data-ref="avatar-container">
              <button type="button" class="component-button component-button--avatar" data-ref="btn-avatar" data-tier="${avatarTier}" title="${escapeHtml(i18n.t('nav.profile'))}" aria-label="${escapeHtml(i18n.t('nav.profile'))}">
                <img class="component-avatar__img" data-ref="avatar-img" src="${avatarSrc}" alt="" />
              </button>
              <span class="component-rail__label">${escapeHtml(i18n.t('nav.profile'))}</span>

              <div class="component-menu-backdrop" data-ref="avatar-menu-backdrop">
                <div class="component-menu component-menu--floating component-menu--w-325 component-menu--h-auto" data-ref="avatar-menu">
                  <div class="component-menu__list" data-ref="panel-main-options">
                    <div class="component-menu__header">
                      <span class="component-drawer__section-title">${escapeHtml(i18n.t('nav.account'))}</span>
                    </div>
                    <div class="component-account-item component-account-item--active" data-ref="active-account-card">
                      <div class="component-avatar component-avatar--sm" data-tier="${avatarTier}">
                        <img class="component-avatar__img" data-ref="active-account-avatar" src="${avatarSrc}" alt="" />
                      </div>
                      <div class="component-account-item__info">
                        <span class="component-account-item__name" data-ref="active-account-name">${escapeHtml(activeSessionUser.username || '')}</span>
                        <span class="component-account-item__email" data-ref="active-account-email">${escapeHtml(activeSessionUser.email || '')}</span>
                      </div>
                      <span class="component-badge component-badge--sm">${escapeHtml(roleLabel)}</span>
                    </div>
                    <div class="component-menu__divider"></div>
                    <button type="button" class="component-menu__item component-menu__item--bordered is-active" data-ref="btn-menu-raffles">
                      <span class="component-menu__item-icon">${ICON_TICKET}</span>
                      <span class="component-menu__item-text">${escapeHtml(i18n.t('app.tab_raffles'))}</span>
                    </button>
                    <button type="button" class="component-menu__item component-menu__item--bordered${canViewBanks ? '' : ' is-hidden'}" data-ref="btn-menu-banks">
                      <span class="component-menu__item-icon">${ICON_BANK}</span>
                      <span class="component-menu__item-text">${escapeHtml(i18n.t('app.tab_bank_accounts'))}</span>
                    </button>
                    <button type="button" class="component-menu__item component-menu__item--bordered${canViewUsers ? '' : ' is-hidden'}" data-ref="btn-menu-users">
                      <span class="component-menu__item-icon">${ICON_USERS}</span>
                      <span class="component-menu__item-text">${escapeHtml(i18n.t('app.tab_users'))}</span>
                    </button>
                    <button type="button" class="component-menu__item component-menu__item--bordered${canViewPermissions ? '' : ' is-hidden'}" data-ref="btn-menu-permissions">
                      <span class="component-menu__item-icon">${ICON_SHIELD}</span>
                      <span class="component-menu__item-text">${escapeHtml(i18n.t('app.tab_permissions'))}</span>
                    </button>
                    <button type="button" class="component-menu__item component-menu__item--bordered${canViewAudit ? '' : ' is-hidden'}" data-ref="btn-menu-audit">
                      <span class="component-menu__item-icon">${ICON_HISTORY}</span>
                      <span class="component-menu__item-text">${escapeHtml(i18n.t('app.tab_audit'))}</span>
                    </button>
                    <button type="button" class="component-menu__item component-menu__item--bordered${canViewBackups ? '' : ' is-hidden'}" data-ref="btn-menu-backups">
                      <span class="component-menu__item-icon">${ICON_BACKUP}</span>
                      <span class="component-menu__item-text">${escapeHtml(i18n.t('app.tab_backups'))}</span>
                    </button>
                    <div class="component-menu__divider"></div>
                    <button type="button" class="component-menu__item component-menu__item--danger" data-ref="btn-logout">
                      <span class="component-menu__item-icon">${ICON_LOGOUT}</span>
                      <span class="component-menu__item-text">${escapeHtml(i18n.t('app.logout'))}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="component-menu-backdrop component-menu-backdrop--drawer" data-ref="drawer-backdrop">
          <div class="component-drawer" data-ref="layout-drawer">
            <div class="component-drawer__collapse-box" data-ref="drawer-collapse-wrapper">
              <button type="button" class="component-drawer__collapse-btn" data-ref="btn-drawer-collapse" title="${escapeHtml(i18n.t('nav.close_drawer'))}" aria-label="${escapeHtml(i18n.t('nav.close_drawer'))}">
                ${ICON_CHEVRON_LEFT}
              </button>
            </div>

            <div class="component-drawer__body" data-ref="drawer-body">
              <div class="component-drawer__brand">
                <img class="component-brand__img component-brand__img--sm" src="/logo.svg" alt="${escapeHtml(i18n.t('auth.brand_alt'))}" />
              </div>

              <div class="component-drawer__group">
                <span class="component-drawer__title">${escapeHtml(i18n.t('nav.navigation'))}</span>
                <button type="button" class="component-menu__item component-menu__item--bordered is-active" data-ref="drawer-nav-raffles">
                  <span class="component-menu__item-icon">${ICON_TICKET}</span>
                  <span class="component-menu__item-text">${escapeHtml(i18n.t('app.tab_raffles'))}</span>
                </button>
                <button type="button" class="component-menu__item component-menu__item--bordered${canViewBanks ? '' : ' is-hidden'}" data-ref="drawer-nav-banks">
                  <span class="component-menu__item-icon">${ICON_BANK}</span>
                  <span class="component-menu__item-text">${escapeHtml(i18n.t('app.tab_bank_accounts'))}</span>
                </button>
                <button type="button" class="component-menu__item component-menu__item--bordered${canViewUsers ? '' : ' is-hidden'}" data-ref="drawer-nav-users">
                  <span class="component-menu__item-icon">${ICON_USERS}</span>
                  <span class="component-menu__item-text">${escapeHtml(i18n.t('app.tab_users'))}</span>
                </button>
                <button type="button" class="component-menu__item component-menu__item--bordered${canViewPermissions ? '' : ' is-hidden'}" data-ref="drawer-nav-permissions">
                  <span class="component-menu__item-icon">${ICON_SHIELD}</span>
                  <span class="component-menu__item-text">${escapeHtml(i18n.t('app.tab_permissions'))}</span>
                </button>
                <button type="button" class="component-menu__item component-menu__item--bordered${canViewAudit ? '' : ' is-hidden'}" data-ref="drawer-nav-audit">
                  <span class="component-menu__item-icon">${ICON_HISTORY}</span>
                  <span class="component-menu__item-text">${escapeHtml(i18n.t('app.tab_audit'))}</span>
                </button>
                <button type="button" class="component-menu__item component-menu__item--bordered${canViewBackups ? '' : ' is-hidden'}" data-ref="drawer-nav-backups">
                  <span class="component-menu__item-icon">${ICON_BACKUP}</span>
                  <span class="component-menu__item-text">${escapeHtml(i18n.t('app.tab_backups'))}</span>
                </button>
              </div>

              <div class="component-drawer__group${canCreateRaffle || canCreateBank ? '' : ' is-hidden'}">
                <span class="component-drawer__title">${escapeHtml(i18n.t('nav.quick_actions'))}</span>
                <button type="button" class="component-menu__item component-menu__item--bordered${canCreateRaffle ? '' : ' is-hidden'}" data-ref="drawer-action-new-raffle">
                  <span class="component-menu__item-icon">${ICON_ADD}</span>
                  <span class="component-menu__item-text">${escapeHtml(i18n.t('raffles.action_create'))}</span>
                </button>
                <button type="button" class="component-menu__item component-menu__item--bordered${canCreateBank ? '' : ' is-hidden'}" data-ref="drawer-action-new-bank">
                  <span class="component-menu__item-icon">${ICON_ADD}</span>
                  <span class="component-menu__item-text">${escapeHtml(i18n.t('banks.action_create'))}</span>
                </button>
              </div>
            </div>

            <div class="component-drawer__footer" data-ref="drawer-footer">
              <div class="component-account-item component-account-item--active">
                <div class="component-avatar component-avatar--sm" data-tier="${avatarTier}">
                  <img class="component-avatar__img" src="${avatarSrc}" alt="" />
                </div>
                <div class="component-account-item__info">
                  <span class="component-account-item__name">${escapeHtml(activeSessionUser.username || '')}</span>
                  <span class="component-account-item__email">${escapeHtml(roleLabel)}</span>
                </div>
              </div>
              <button type="button" class="component-menu__item component-menu__item--danger" data-ref="btn-drawer-logout">
                <span class="component-menu__item-icon">${ICON_LOGOUT}</span>
                <span class="component-menu__item-text">${escapeHtml(i18n.t('app.logout'))}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <div class="component-wrapper component-wrapper--full" data-ref="main-wrapper">
        <div class="component-block component-block--flush" data-ref="raffles-block">
          <div class="component-block__header" data-ref="raffles-header">
            <div class="component-title-badge" data-ref="raffles-title-badge">
              <h1 class="component-title-badge__text" data-ref="raffles-title">${escapeHtml(i18n.t('raffles.title'))}</h1>
              <span class="component-badge component-badge--sm" data-ref="raffles-count-badge">0</span>
              <span class="component-badge component-badge--sm is-hidden" data-ref="raffles-selected-badge"></span>
            </div>
            <div class="component-block__actions" data-ref="raffles-header-actions">
              <div class="component-group component-group--actions is-hidden" data-ref="raffles-selection-actions">
                <button type="button" class="component-button component-button--h36 component-button--black component-button--icon-only${canViewOrders ? '' : ' is-hidden'}" data-ref="btn-view-payments" aria-label="${escapeHtml(i18n.t('raffles.action_view_payments'))}" title="${escapeHtml(i18n.t('raffles.action_view_payments'))}">
                  ${ICON_PAYMENTS}
                </button>
                <button type="button" class="component-button component-button--h36 component-button--secondary component-button--icon-only${canDrawWinner ? '' : ' is-hidden'}" data-ref="btn-draw-winner" aria-label="${escapeHtml(i18n.t('draw.action_open'))}" title="${escapeHtml(i18n.t('draw.action_open'))}">
                  ${ICON_TROPHY}
                </button>
                <button type="button" class="component-button component-button--h36 component-button--secondary component-button--icon-only${canEditRaffle ? '' : ' is-hidden'}" data-ref="btn-edit-raffle" aria-label="${escapeHtml(i18n.t('common.edit'))}" title="${escapeHtml(i18n.t('common.edit'))}">
                  ${ICON_EDIT}
                </button>
                <button type="button" class="component-button component-button--h36 component-button--danger component-button--icon-only${canDeleteRaffle ? '' : ' is-hidden'}" data-ref="btn-delete-raffle" aria-label="${escapeHtml(i18n.t('common.delete'))}" title="${escapeHtml(i18n.t('common.delete'))}">
                  ${ICON_DELETE}
                </button>
                <button type="button" class="component-button component-button--h36 component-button--secondary component-button--icon-only" data-ref="btn-clear-selection" aria-label="${escapeHtml(i18n.t('common.close'))}" title="${escapeHtml(i18n.t('common.close'))}">
                  ${ICON_CLOSE}
                </button>
              </div>
              <div class="component-group component-group--actions" data-ref="raffles-default-actions">
                <button type="button" class="component-button component-button--h40 component-button--icon-only" data-ref="btn-toggle-search" aria-label="${escapeHtml(i18n.t('common.search'))}" title="${escapeHtml(i18n.t('common.search'))}">
                  ${ICON_SEARCH}
                </button>
                <button type="button" class="component-button component-button--h40 component-button--icon-only" data-ref="btn-refresh-raffles" aria-label="${escapeHtml(i18n.t('common.refresh'))}" title="${escapeHtml(i18n.t('common.refresh'))}">
                  ${ICON_REFRESH}
                </button>
                <button type="button" class="component-button component-button--h40 component-button--black component-button--icon-only${canCreateRaffle ? '' : ' is-hidden'}" data-ref="btn-create-raffle" aria-label="${escapeHtml(i18n.t('raffles.action_create'))}" title="${escapeHtml(i18n.t('raffles.action_create'))}">
                  ${ICON_ADD}
                </button>
              </div>
            </div>
          </div>

          <div class="component-floating-search is-hidden" data-ref="raffles-search-toolbar">
            <div class="component-floating-search__inner">
              <div class="component-search component-search--floating" data-ref="search-box">
                <div class="component-search__icon">${ICON_SEARCH}</div>
                <div class="component-search__input-box">
                  <input class="component-search__input" data-ref="raffles-search-input" type="text" maxlength="100" autocomplete="off" placeholder="${escapeHtml(i18n.t('raffles.search_placeholder'))}" />
                </div>
                <button type="button" class="component-button component-button--h34 component-button--icon-only is-hidden" data-ref="btn-clear-search" aria-label="${escapeHtml(i18n.t('common.clear_search'))}">
                  ${ICON_CLOSE}
                </button>
              </div>
            </div>
          </div>

          <div class="component-block__scrollable" data-ref="raffles-scrollable">
            <div class="component-table-wrapper component-table-wrapper--flush" data-ref="raffles-table-wrapper">
              <table class="component-table component-table--flush" data-ref="raffles-table">
                <thead>
                  <tr>
                    <th class="component-table__cell--pl20">${escapeHtml(i18n.t('raffles.col_name'))}</th>
                    <th>${escapeHtml(i18n.t('raffles.col_status'))}</th>
                    <th>${escapeHtml(i18n.t('raffles.col_cutoff_date'))}</th>
                    <th>${escapeHtml(i18n.t('raffles.col_end_date'))}</th>
                    <th>${escapeHtml(i18n.t('raffles.col_tickets'))}</th>
                    <th class="component-table__cell--pr20">${escapeHtml(i18n.t('raffles.col_price'))}</th>
                  </tr>
                </thead>
                <tbody data-ref="raffles-tbody"></tbody>
              </table>
              <div class="component-empty-state is-hidden" data-ref="raffles-empty-state">
                <div class="component-empty-state__icon">${ICON_TICKET}</div>
                <h2 class="component-empty-state__title" data-ref="empty-title"></h2>
                <p class="component-empty-state__desc" data-ref="empty-desc"></p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  const mainWrapper = appRoot.querySelector('[data-ref="main-wrapper"]');
  const rafflesBlock = appRoot.querySelector('[data-ref="raffles-block"]');
  const drawerEl = appRoot.querySelector('[data-ref="layout-drawer"]');
  const drawerBackdrop = appRoot.querySelector('[data-ref="drawer-backdrop"]');
  const btnToggleDrawer = appRoot.querySelector('[data-ref="btn-toggle-drawer"]');
  const btnDrawerCollapse = appRoot.querySelector('[data-ref="btn-drawer-collapse"]');
  const railItemRaffles = appRoot.querySelector('[data-ref="rail-item-raffles"]');
  const railItemBanks = appRoot.querySelector('[data-ref="rail-item-banks"]');
  const railItemUsers = appRoot.querySelector('[data-ref="rail-item-users"]');
  const railItemPermissions = appRoot.querySelector('[data-ref="rail-item-permissions"]');
  const railItemAudit = appRoot.querySelector('[data-ref="rail-item-audit"]');
  const railItemBackups = appRoot.querySelector('[data-ref="rail-item-backups"]');
  const drawerNavRaffles = appRoot.querySelector('[data-ref="drawer-nav-raffles"]');
  const drawerNavBanks = appRoot.querySelector('[data-ref="drawer-nav-banks"]');
  const drawerNavUsers = appRoot.querySelector('[data-ref="drawer-nav-users"]');
  const drawerNavPermissions = appRoot.querySelector('[data-ref="drawer-nav-permissions"]');
  const drawerNavAudit = appRoot.querySelector('[data-ref="drawer-nav-audit"]');
  const drawerNavBackups = appRoot.querySelector('[data-ref="drawer-nav-backups"]');
  const drawerActionNewRaffle = appRoot.querySelector('[data-ref="drawer-action-new-raffle"]');
  const drawerActionNewBank = appRoot.querySelector('[data-ref="drawer-action-new-bank"]');
  const btnDrawerLogout = appRoot.querySelector('[data-ref="btn-drawer-logout"]');
  const avatarContainer = appRoot.querySelector('[data-ref="avatar-container"]');
  const btnAvatar = appRoot.querySelector('[data-ref="btn-avatar"]');
  const avatarMenuBackdrop = appRoot.querySelector('[data-ref="avatar-menu-backdrop"]');
  const avatarMenu = appRoot.querySelector('[data-ref="avatar-menu"]');
  const btnMenuRaffles = appRoot.querySelector('[data-ref="btn-menu-raffles"]');
  const btnMenuBanks = appRoot.querySelector('[data-ref="btn-menu-banks"]');
  const btnMenuUsers = appRoot.querySelector('[data-ref="btn-menu-users"]');
  const btnMenuPermissions = appRoot.querySelector('[data-ref="btn-menu-permissions"]');
  const btnMenuAudit = appRoot.querySelector('[data-ref="btn-menu-audit"]');
  const btnMenuBackups = appRoot.querySelector('[data-ref="btn-menu-backups"]');
  const btnViewPayments = appRoot.querySelector('[data-ref="btn-view-payments"]');
  const btnDrawWinner = appRoot.querySelector('[data-ref="btn-draw-winner"]');
  const tbody = appRoot.querySelector('[data-ref="raffles-tbody"]');
  const tableEl = appRoot.querySelector('[data-ref="raffles-table"]');
  const emptyState = appRoot.querySelector('[data-ref="raffles-empty-state"]');
  const emptyTitle = appRoot.querySelector('[data-ref="empty-title"]');
  const emptyDesc = appRoot.querySelector('[data-ref="empty-desc"]');
  const countBadge = appRoot.querySelector('[data-ref="raffles-count-badge"]');
  const selectedBadge = appRoot.querySelector('[data-ref="raffles-selected-badge"]');
  const selectionActions = appRoot.querySelector('[data-ref="raffles-selection-actions"]');
  const defaultActions = appRoot.querySelector('[data-ref="raffles-default-actions"]');
  const searchToolbar = appRoot.querySelector('[data-ref="raffles-search-toolbar"]');
  const searchInput = appRoot.querySelector('[data-ref="raffles-search-input"]');
  const btnClearSearch = appRoot.querySelector('[data-ref="btn-clear-search"]');
  const btnToggleSearch = appRoot.querySelector('[data-ref="btn-toggle-search"]');
  const btnRefresh = appRoot.querySelector('[data-ref="btn-refresh-raffles"]');
  const btnCreate = appRoot.querySelector('[data-ref="btn-create-raffle"]');
  const btnEdit = appRoot.querySelector('[data-ref="btn-edit-raffle"]');
  const btnDelete = appRoot.querySelector('[data-ref="btn-delete-raffle"]');
  const btnClearSelection = appRoot.querySelector('[data-ref="btn-clear-selection"]');
  const btnLogout = appRoot.querySelector('[data-ref="btn-logout"]');

  let isDrawerOpen = false;
  const setDrawerOpen = (open) => {
    isDrawerOpen = Boolean(open);
    drawerEl?.classList.toggle('is-open', isDrawerOpen);
    drawerBackdrop?.classList.toggle('is-open', isDrawerOpen);
    btnToggleDrawer?.classList.toggle('is-active', isDrawerOpen);
  };

  const setAvatarMenuOpen = (open) => {
    const next = Boolean(open);
    avatarMenu?.classList.toggle('is-open', next);
    avatarMenuBackdrop?.classList.toggle('is-open', next);
  };

  const setActiveNavSection = (section) => {
    const isRaffles = section === 'raffles';
    const isBanks = section === 'banks';
    const isUsers = section === 'users';
    const isPermissions = section === 'permissions';
    const isAudit = section === 'audit';
    const isBackups = section === 'backups';
    railItemRaffles?.classList.toggle('is-active', isRaffles);
    railItemBanks?.classList.toggle('is-active', isBanks);
    railItemUsers?.classList.toggle('is-active', isUsers);
    railItemPermissions?.classList.toggle('is-active', isPermissions);
    railItemAudit?.classList.toggle('is-active', isAudit);
    railItemBackups?.classList.toggle('is-active', isBackups);
    drawerNavRaffles?.classList.toggle('is-active', isRaffles);
    drawerNavBanks?.classList.toggle('is-active', isBanks);
    drawerNavUsers?.classList.toggle('is-active', isUsers);
    drawerNavPermissions?.classList.toggle('is-active', isPermissions);
    drawerNavAudit?.classList.toggle('is-active', isAudit);
    drawerNavBackups?.classList.toggle('is-active', isBackups);
    btnMenuRaffles?.classList.toggle('is-active', isRaffles);
    btnMenuBanks?.classList.toggle('is-active', isBanks);
    btnMenuUsers?.classList.toggle('is-active', isUsers);
    btnMenuPermissions?.classList.toggle('is-active', isPermissions);
    btnMenuAudit?.classList.toggle('is-active', isAudit);
    btnMenuBackups?.classList.toggle('is-active', isBackups);
  };

  btnToggleDrawer?.addEventListener('click', (e) => {
    e.preventDefault();
    setAvatarMenuOpen(false);
    setDrawerOpen(!isDrawerOpen);
  });

  btnDrawerCollapse?.addEventListener('click', (e) => {
    e.preventDefault();
    setDrawerOpen(false);
  });

  drawerBackdrop?.addEventListener('click', (e) => {
    if (e.target === drawerBackdrop) {
      setDrawerOpen(false);
    }
  });

  btnAvatar?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const currentlyOpen = Boolean(avatarMenu?.classList.contains('is-open'));
    setAvatarMenuOpen(!currentlyOpen);
  });

  avatarMenuBackdrop?.addEventListener('click', (e) => {
    if (e.target === avatarMenuBackdrop) {
      setAvatarMenuOpen(false);
    }
  });

  const handleGlobalMenuClose = (e) => {
    if (!avatarMenu?.classList.contains('is-open')) return;
    if (avatarContainer && !avatarContainer.contains(e.target)) {
      setAvatarMenuOpen(false);
    }
  };

  const handleGlobalKeydown = (e) => {
    if (e.key === 'Escape') {
      if (avatarMenu?.classList.contains('is-open')) {
        setAvatarMenuOpen(false);
      } else if (isDrawerOpen && window.innerWidth <= 768) {
        setDrawerOpen(false);
      }
    }
  };

  document.addEventListener('click', handleGlobalMenuClose);
  document.addEventListener('keydown', handleGlobalKeydown);

  const cleanupWorkspaceListeners = () => {
    document.removeEventListener('click', handleGlobalMenuClose);
    document.removeEventListener('keydown', handleGlobalKeydown);
  };

  let raffles = [];
  let selectedUuid = null;
  let searchQuery = '';
  let searchTimer = null;

  const getSelectedRaffle = () => raffles.find((item) => item.uuid === selectedUuid) || null;

  const syncSelectionUi = () => {
    const selected = getSelectedRaffle();
    if (selected) {
      selectionActions?.classList.remove('is-hidden');
      defaultActions?.classList.add('is-hidden');
      if (selectedBadge) {
        selectedBadge.textContent = i18n.t('raffles.selected_count', { count: 1 });
        selectedBadge.classList.remove('is-hidden');
      }
    } else {
      selectionActions?.classList.add('is-hidden');
      defaultActions?.classList.remove('is-hidden');
      selectedBadge?.classList.add('is-hidden');
    }

    tbody?.querySelectorAll('tr[data-raffle-uuid]').forEach((row) => {
      row.classList.toggle('is-selected', row.getAttribute('data-raffle-uuid') === selectedUuid);
    });
  };

  const renderTable = () => {
    if (!tbody || !tableEl || !emptyState) return;
    if (countBadge) {
      countBadge.textContent = String(raffles.length);
    }

    if (raffles.length === 0) {
      tbody.innerHTML = '';
      tableEl.classList.add('is-hidden');
      if (emptyTitle) {
        emptyTitle.textContent = searchQuery ? i18n.t('raffles.empty_search_title') : i18n.t('raffles.empty_title');
      }
      if (emptyDesc) {
        emptyDesc.textContent = searchQuery ? i18n.t('raffles.empty_search_desc') : i18n.t('raffles.empty_desc');
      }
      emptyState.classList.remove('is-hidden');
      syncSelectionUi();
      return;
    }

    emptyState.classList.add('is-hidden');
    tableEl.classList.remove('is-hidden');

    tbody.innerHTML = raffles
      .map((raffle) => {
        const statusText = i18n.t(`raffles.status_${raffle.status || 'active'}`);
        const statusClass = getStatusBadgeClass(raffle.status);
        const ticketsText = i18n.t('raffles.tickets_format', { count: raffle.ticket_count });
        const priceText = formatPrice(raffle.ticket_price, raffle.currency);
        const paidPct = typeof raffle.paid_percent === 'number' ? raffle.paid_percent : 0;
        const progressLabel = raffle.min_paid_percent
          ? i18n.t('raffles.progress_goal_format', { min: raffle.min_paid_percent, paid: paidPct })
          : i18n.t('raffles.progress_format', { paid: paidPct });
        const inReviewSuffix = Number(raffle.in_review_tickets_count || 0) > 0
          ? ` · ${i18n.t('raffles.in_review_format', { count: raffle.in_review_tickets_count })}`
          : '';
        const progressSubHtml = `<span class="component-table__sub">${escapeHtml(progressLabel + inReviewSuffix)}</span>`;

        const thumbHtml = raffle.main_photo_url
          ? `<img class="component-table__thumb" src="${escapeHtml(raffle.main_photo_url)}" alt="${escapeHtml(raffle.name)}" />`
          : '';

        return `
          <tr data-raffle-uuid="${escapeHtml(raffle.uuid)}">
            <td class="component-table__cell--pl20">
              <div class="component-table__title-row">
                ${thumbHtml}
                <div class="component-table__meta">
                  <span class="component-table__title">${escapeHtml(raffle.name)}</span>
                  ${progressSubHtml}
                </div>
              </div>
            </td>
            <td><span class="component-badge component-badge--sm ${statusClass}">${escapeHtml(statusText)}</span></td>
            <td><span class="component-badge component-badge--sm">${escapeHtml(formatDateTimeDisplay(raffle.cutoff_date))}</span></td>
            <td><span class="component-badge component-badge--sm">${escapeHtml(formatDateTimeDisplay(raffle.end_date))}</span></td>
            <td><span class="component-badge component-badge--sm">${escapeHtml(ticketsText)}</span></td>
            <td class="component-table__cell--pr20"><span class="component-badge component-badge--sm">${escapeHtml(priceText)}</span></td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('tr[data-raffle-uuid]').forEach((row) => {
      row.addEventListener('click', () => {
        const uuid = row.getAttribute('data-raffle-uuid');
        selectedUuid = selectedUuid === uuid ? null : uuid;
        syncSelectionUi();
      });
      row.addEventListener('dblclick', () => {
        const uuid = row.getAttribute('data-raffle-uuid');
        const target = raffles.find((item) => item.uuid === uuid);
        if (target) {
          selectedUuid = target.uuid;
          syncSelectionUi();
          openRaffleModal(target);
        }
      });
    });

    syncSelectionUi();
  };

  const loadRaffles = async () => {
    const qs = searchQuery ? `?search=${encodeURIComponent(searchQuery)}` : '';
    const res = await desktopApi('GET', `/api/raffles${qs}`);
    if (handleSessionExpiredIfNeeded(res)) return;
    if (!res.ok) {
      window.toast?.error(resolveApiErrorMessage(res, 'raffles.error_load'));
      return;
    }
    raffles = Array.isArray(res.raffles) ? res.raffles : [];
    if (selectedUuid && !raffles.some((item) => item.uuid === selectedUuid)) {
      selectedUuid = null;
    }
    renderTable();
  };

  const isValidHttpUrl = (raw) => {
    const trimmed = String(raw || '').trim();
    if (!trimmed || trimmed.length > 512) return false;
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  };

  const readFileAsDataUrl = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('READ_ERROR'));
    reader.readAsDataURL(file);
  });

  const uploadRafflePhotoFile = async (file) => {
    if (!file) return null;
    if (file.size > 5 * 1024 * 1024) {
      window.toast?.error(i18n.t('raffles.error_photo_too_large'));
      return null;
    }
    try {
      const dataBase64 = await readFileAsDataUrl(file);
      const res = await desktopApi('POST', '/api/raffles/upload-photo', {
        dataBase64,
        filename: file.name || 'raffle-photo.jpg',
      });
      if (handleSessionExpiredIfNeeded(res)) return null;
      if (!res.ok || !res.url) {
        window.toast?.error(resolveApiErrorMessage(res, 'raffles.error_photo_upload'));
        return null;
      }
      window.toast?.success(i18n.t('raffles.photo_uploaded'));
      return res.url;
    } catch {
      window.toast?.error(i18n.t('raffles.error_photo_upload'));
      return null;
    }
  };

  const openRaffleModal = async (existing = null) => {
    const isEdit = Boolean(existing);
    const currentStatus = existing?.status || 'active';
    const currentCurrency = existing?.currency || 'MXN';
    let secondaryPhotos = Array.isArray(existing?.secondary_photos) ? [...existing.secondary_photos] : [];
    const linkedBankIds = new Set(Array.isArray(existing?.bank_account_ids) ? existing.bank_account_ids : []);

    let allBankAccounts = [];
    const banksRes = await desktopApi('GET', '/api/bank-accounts');
    if (handleSessionExpiredIfNeeded(banksRes)) return;
    if (banksRes.ok && Array.isArray(banksRes.bank_accounts)) {
      allBankAccounts = banksRes.bank_accounts;
    }

    const bankChecklistHtml = allBankAccounts.length > 0
      ? allBankAccounts
          .map((acc) => {
            const channelLabel = acc.channel === 'cash_deposit'
              ? i18n.t('banks.channel_cash')
              : i18n.t('banks.channel_transfer');
            const tail = acc.card_number
              ? `•••• ${acc.card_number.slice(-4)}`
              : (acc.clabe ? `CLABE •••• ${acc.clabe.slice(-4)}` : (acc.account_number || ''));
            const checked = linkedBankIds.has(acc.id) ? ' checked' : '';
            const sat = acc.is_saturated ? ` · ${i18n.t('banks.status_saturated')}` : '';
            return `
              <label class="component-check-item">
                <input type="checkbox" data-ref="raffle-bank-checkbox" value="${acc.id}"${checked} />
                <span><strong>${escapeHtml(acc.bank_name)}</strong> (${escapeHtml(channelLabel)}${tail ? ` · ${escapeHtml(tail)}` : ''}${escapeHtml(sat)})</span>
              </label>
            `;
          })
          .join('')
      : `<span class="component-table__sub">${escapeHtml(i18n.t('raffles.banks_empty_hint'))}</span>`;

    const currencyDropdownHtml = renderDropdownFieldHtml({
      dataRef: 'dropdown-raffle-currency',
      label: i18n.t('raffles.field_currency'),
      options: [
        { label: 'MXN', value: 'MXN' },
        { label: 'USD', value: 'USD' },
        { label: 'EUR', value: 'EUR' },
      ],
      selectedValue: currentCurrency,
    });

    const statusDropdownHtml = renderDropdownFieldHtml({
      dataRef: 'dropdown-raffle-status',
      label: i18n.t('raffles.field_status'),
      options: [
        { label: i18n.t('raffles.status_active'), value: 'active' },
        { label: i18n.t('raffles.status_rescheduled'), value: 'rescheduled' },
        { label: i18n.t('raffles.status_draft'), value: 'draft' },
        { label: i18n.t('raffles.status_closed'), value: 'closed' },
        { label: i18n.t('raffles.status_completed'), value: 'completed' },
      ],
      selectedValue: currentStatus,
    });

    const bodyHtml = `
      <div class="component-form-stack" data-ref="raffle-form">
        <label class="component-field">
          <input type="text" class="component-field__input" data-ref="input-raffle-name" maxlength="150" placeholder=" " value="${escapeHtml(existing?.name || '')}" />
          <span class="component-field__label">${escapeHtml(i18n.t('raffles.field_name'))}</span>
        </label>

        <label class="component-field component-field--textarea">
          <textarea class="component-field__textarea" data-ref="input-raffle-description" maxlength="5000" placeholder=" ">${escapeHtml(existing?.description || '')}</textarea>
          <span class="component-field__label">${escapeHtml(i18n.t('raffles.field_description'))}</span>
        </label>

        <div class="component-form-field">
          <div class="component-input-row">
            <label class="component-field">
              <input type="url" class="component-field__input" data-ref="input-raffle-main-photo" maxlength="512" placeholder=" " value="${escapeHtml(existing?.main_photo_url || '')}" />
              <span class="component-field__label">${escapeHtml(i18n.t('raffles.field_main_photo'))}</span>
            </label>
            <button type="button" class="component-button component-button--secondary" data-ref="btn-upload-main-photo">
              ${ICON_UPLOAD}
              <span>${escapeHtml(i18n.t('raffles.action_upload_photo'))}</span>
            </button>
            <input type="file" class="is-hidden" data-ref="file-main-photo" accept="image/png,image/jpeg,image/webp" />
          </div>
          <div class="component-photo-preview is-hidden" data-ref="main-photo-preview">
            <img class="component-photo-preview__img" data-ref="main-photo-preview-img" alt="${escapeHtml(i18n.t('raffles.photo_preview_alt'))}" />
            <button type="button" class="component-photo-remove" data-ref="btn-remove-main-photo" aria-label="${escapeHtml(i18n.t('raffles.action_remove_photo'))}" title="${escapeHtml(i18n.t('raffles.action_remove_photo'))}">
              ${ICON_CLOSE}
            </button>
          </div>
        </div>

        <div class="component-form-field">
          <div class="component-input-row">
            <label class="component-field">
              <input type="url" class="component-field__input" data-ref="input-secondary-photo-url" maxlength="512" placeholder=" " />
              <span class="component-field__label">${escapeHtml(i18n.t('raffles.field_secondary_photos'))}</span>
            </label>
            <button type="button" class="component-button component-button--secondary" data-ref="btn-add-secondary-url">
              ${ICON_ADD}
              <span>${escapeHtml(i18n.t('raffles.action_add_photo'))}</span>
            </button>
            <button type="button" class="component-button component-button--secondary" data-ref="btn-upload-secondary-photo">
              ${ICON_UPLOAD}
              <span>${escapeHtml(i18n.t('raffles.action_upload_photo'))}</span>
            </button>
            <input type="file" class="is-hidden" data-ref="file-secondary-photo" accept="image/png,image/jpeg,image/webp" multiple />
          </div>
          <div class="component-photo-grid is-hidden" data-ref="secondary-photos-grid"></div>
        </div>

        <div class="component-form-grid component-form-grid--2">
          <label class="component-field">
            <input type="datetime-local" class="component-field__input component-field__input--date" data-ref="input-raffle-cutoff" placeholder=" " value="${escapeHtml(toDateTimeLocalValue(existing?.cutoff_date))}" />
            <span class="component-field__label">${escapeHtml(i18n.t('raffles.field_cutoff_date'))}</span>
          </label>
          <label class="component-field">
            <input type="datetime-local" class="component-field__input component-field__input--date" data-ref="input-raffle-end" placeholder=" " value="${escapeHtml(toDateTimeLocalValue(existing?.end_date))}" />
            <span class="component-field__label">${escapeHtml(i18n.t('raffles.field_end_date'))}</span>
          </label>
        </div>

        <div class="component-form-grid component-form-grid--2">
          <label class="component-field">
            <input type="number" min="1" max="10000000" step="1" class="component-field__input" data-ref="input-raffle-tickets" placeholder=" " value="${escapeHtml(String(existing?.ticket_count ?? 100))}" />
            <span class="component-field__label">${escapeHtml(i18n.t('raffles.field_tickets'))}</span>
          </label>
          <label class="component-field">
            <input type="number" min="0" max="99999999.99" step="0.01" class="component-field__input" data-ref="input-raffle-price" placeholder=" " value="${escapeHtml(String(existing?.ticket_price ?? 0))}" />
            <span class="component-field__label">${escapeHtml(i18n.t('raffles.field_price'))}</span>
          </label>
        </div>

        <div class="component-form-grid component-form-grid--2">
          ${currencyDropdownHtml}
          ${statusDropdownHtml}
        </div>

        <div class="component-form-grid component-form-grid--2">
          <label class="component-field">
            <input type="number" min="0" max="100" step="1" class="component-field__input" data-ref="input-raffle-min-paid" placeholder=" " value="${escapeHtml(String(existing?.min_paid_percent ?? 0))}" />
            <span class="component-field__label">${escapeHtml(i18n.t('raffles.field_min_paid_percent'))}</span>
          </label>
          <div class="component-switch-row">
            <span class="component-switch-row__label">${escapeHtml(i18n.t('raffles.field_show_paid_progress'))}</span>
            <label class="component-switch">
              <input type="checkbox" class="component-switch__input" data-ref="input-raffle-show-progress" ${existing?.show_paid_progress ? 'checked' : ''} />
              <span class="component-switch__track"><span class="component-switch__thumb"></span></span>
            </label>
          </div>
        </div>

        <div class="component-form-field">
          <span class="component-form-field__label">${escapeHtml(i18n.t('raffles.field_bank_accounts'))}</span>
          <div class="component-check-list" data-ref="raffle-banks-list">${bankChecklistHtml}</div>
        </div>
      </div>
    `;

    let currencyDd = null;
    let statusDd = null;

    const modalInst = window.openModal({
      bodyHtml,
      confirmClass: 'component-button--black',
      confirmText: i18n.t('common.save'),
      description: isEdit ? i18n.t('raffles.modal_edit_desc') : i18n.t('raffles.modal_create_desc'),
      onClose: () => {
        currencyDd?.destroy();
        statusDd?.destroy();
      },
      onConfirm: async (inst) => {
        inst.clearError();
        const name = (inst.body.querySelector('[data-ref="input-raffle-name"]')?.value || '').trim();
        const description = (inst.body.querySelector('[data-ref="input-raffle-description"]')?.value || '').trim();
        const mainPhotoUrl = (inst.body.querySelector('[data-ref="input-raffle-main-photo"]')?.value || '').trim();
        const cutoffDate = (inst.body.querySelector('[data-ref="input-raffle-cutoff"]')?.value || '').trim();
        const endDate = (inst.body.querySelector('[data-ref="input-raffle-end"]')?.value || '').trim();
        const ticketCount = Number(inst.body.querySelector('[data-ref="input-raffle-tickets"]')?.value);
        const ticketPrice = Number(inst.body.querySelector('[data-ref="input-raffle-price"]')?.value);
        const currency = currencyDd?.getValue() || 'MXN';
        const status = statusDd?.getValue() || 'active';
        const rawMinPaid = (inst.body.querySelector('[data-ref="input-raffle-min-paid"]')?.value || '').trim();
        const minPaidVal = rawMinPaid === '' ? 0 : Number(rawMinPaid);
        const showPaidProgress = Boolean(inst.body.querySelector('[data-ref="input-raffle-show-progress"]')?.checked);

        if (name.length < 2 || name.length > 150) {
          inst.showError(i18n.t('raffles.error_invalid_name'));
          return false;
        }
        if (mainPhotoUrl && !isValidHttpUrl(mainPhotoUrl)) {
          inst.showError(i18n.t('raffles.error_invalid_photo_url'));
          return false;
        }
        if (!cutoffDate || !endDate) {
          inst.showError(i18n.t('raffles.error_dates_required'));
          return false;
        }
        if (new Date(cutoffDate).getTime() > new Date(endDate).getTime()) {
          inst.showError(i18n.t('raffles.error_cutoff_after_end'));
          return false;
        }
        if (!Number.isInteger(ticketCount) || ticketCount < 1 || ticketCount > 10000000) {
          inst.showError(i18n.t('raffles.error_invalid_tickets'));
          return false;
        }
        if (!Number.isFinite(ticketPrice) || ticketPrice < 0) {
          inst.showError(i18n.t('raffles.error_invalid_price'));
          return false;
        }
        if (!Number.isInteger(minPaidVal) || minPaidVal < 0 || minPaidVal > 100) {
          inst.showError(i18n.t('raffles.error_invalid_min_paid'));
          return false;
        }

        const selectedBankIds = Array.from(
          inst.body.querySelectorAll('[data-ref="raffle-bank-checkbox"]:checked')
        ).map((el) => Number(el.value)).filter((n) => Number.isInteger(n) && n > 0);

        const payload = {
          bank_account_ids: selectedBankIds,
          currency,
          cutoff_date: localDateTimeToUtcIso(cutoffDate),
          description,
          end_date: localDateTimeToUtcIso(endDate),
          main_photo_url: mainPhotoUrl || null,
          min_paid_percent: minPaidVal === 0 ? null : minPaidVal,
          name,
          secondary_photos: secondaryPhotos,
          show_paid_progress: showPaidProgress,
          status,
          ticket_count: ticketCount,
          ticket_price: ticketPrice,
        };

        const res = isEdit && existing
          ? await desktopApi('PATCH', `/api/raffles/${encodeURIComponent(existing.uuid)}`, payload)
          : await desktopApi('POST', '/api/raffles', payload);

        if (handleSessionExpiredIfNeeded(res)) return true;
        if (!res.ok) {
          inst.showError(resolveApiErrorMessage(res, 'raffles.error_save'));
          return false;
        }

        window.toast?.success(isEdit ? i18n.t('raffles.updated_success') : i18n.t('raffles.created_success'));
        await loadRaffles();
        return true;
      },
      size: 'md',
      title: isEdit ? i18n.t('raffles.modal_edit_title') : i18n.t('raffles.modal_create_title'),
    });

    const mainPhotoInput = modalInst.body.querySelector('[data-ref="input-raffle-main-photo"]');
    const mainPhotoPreview = modalInst.body.querySelector('[data-ref="main-photo-preview"]');
    const mainPhotoPreviewImg = modalInst.body.querySelector('[data-ref="main-photo-preview-img"]');
    const btnRemoveMainPhoto = modalInst.body.querySelector('[data-ref="btn-remove-main-photo"]');
    const btnUploadMainPhoto = modalInst.body.querySelector('[data-ref="btn-upload-main-photo"]');
    const fileMainPhoto = modalInst.body.querySelector('[data-ref="file-main-photo"]');

    const secondaryUrlInput = modalInst.body.querySelector('[data-ref="input-secondary-photo-url"]');
    const btnAddSecondaryUrl = modalInst.body.querySelector('[data-ref="btn-add-secondary-url"]');
    const btnUploadSecondaryPhoto = modalInst.body.querySelector('[data-ref="btn-upload-secondary-photo"]');
    const fileSecondaryPhoto = modalInst.body.querySelector('[data-ref="file-secondary-photo"]');
    const secondaryGrid = modalInst.body.querySelector('[data-ref="secondary-photos-grid"]');

    const syncMainPhotoPreview = () => {
      const url = (mainPhotoInput?.value || '').trim();
      if (url && isValidHttpUrl(url)) {
        if (mainPhotoPreviewImg) mainPhotoPreviewImg.src = url;
        mainPhotoPreview?.classList.remove('is-hidden');
      } else {
        if (mainPhotoPreviewImg) mainPhotoPreviewImg.removeAttribute('src');
        mainPhotoPreview?.classList.add('is-hidden');
      }
    };

    const renderSecondaryGrid = () => {
      if (!secondaryGrid) return;
      if (secondaryPhotos.length === 0) {
        secondaryGrid.innerHTML = '';
        secondaryGrid.classList.add('is-hidden');
        return;
      }
      secondaryGrid.classList.remove('is-hidden');
      secondaryGrid.innerHTML = secondaryPhotos
        .map(
          (url, index) => `
            <div class="component-photo-thumb" data-photo-index="${index}">
              <img class="component-photo-thumb__img" src="${escapeHtml(url)}" alt="${escapeHtml(i18n.t('raffles.photo_preview_alt'))}" />
              <button type="button" class="component-photo-remove" data-action="remove-secondary" data-photo-index="${index}" aria-label="${escapeHtml(i18n.t('raffles.action_remove_photo'))}" title="${escapeHtml(i18n.t('raffles.action_remove_photo'))}">
                ${ICON_CLOSE}
              </button>
            </div>
          `
        )
        .join('');

      secondaryGrid.querySelectorAll('[data-action="remove-secondary"]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          const idx = Number(btn.getAttribute('data-photo-index'));
          if (Number.isInteger(idx) && idx >= 0 && idx < secondaryPhotos.length) {
            secondaryPhotos.splice(idx, 1);
            renderSecondaryGrid();
          }
        });
      });
    };

    mainPhotoInput?.addEventListener('input', syncMainPhotoPreview);

    btnRemoveMainPhoto?.addEventListener('click', (e) => {
      e.preventDefault();
      if (mainPhotoInput) mainPhotoInput.value = '';
      syncMainPhotoPreview();
    });

    btnUploadMainPhoto?.addEventListener('click', (e) => {
      e.preventDefault();
      fileMainPhoto?.click();
    });

    fileMainPhoto?.addEventListener('change', async () => {
      const file = fileMainPhoto.files && fileMainPhoto.files[0];
      fileMainPhoto.value = '';
      if (!file || !btnUploadMainPhoto) return;
      btnUploadMainPhoto.disabled = true;
      try {
        const uploadedUrl = await uploadRafflePhotoFile(file);
        if (uploadedUrl && mainPhotoInput) {
          mainPhotoInput.value = uploadedUrl;
          syncMainPhotoPreview();
        }
      } finally {
        btnUploadMainPhoto.disabled = false;
      }
    });

    const addSecondaryUrl = (rawUrl) => {
      const trimmed = String(rawUrl || '').trim();
      if (!isValidHttpUrl(trimmed)) {
        modalInst.showError(i18n.t('raffles.error_invalid_photo_url'));
        return false;
      }
      if (secondaryPhotos.includes(trimmed)) {
        return true;
      }
      if (secondaryPhotos.length >= 20) {
        modalInst.showError(i18n.t('raffles.error_secondary_limit'));
        return false;
      }
      modalInst.clearError();
      secondaryPhotos.push(trimmed);
      renderSecondaryGrid();
      return true;
    };

    btnAddSecondaryUrl?.addEventListener('click', (e) => {
      e.preventDefault();
      if (!secondaryUrlInput) return;
      if (addSecondaryUrl(secondaryUrlInput.value)) {
        secondaryUrlInput.value = '';
      }
    });

    secondaryUrlInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (addSecondaryUrl(secondaryUrlInput.value)) {
          secondaryUrlInput.value = '';
        }
      }
    });

    btnUploadSecondaryPhoto?.addEventListener('click', (e) => {
      e.preventDefault();
      fileSecondaryPhoto?.click();
    });

    fileSecondaryPhoto?.addEventListener('change', async () => {
      const files = fileSecondaryPhoto.files ? Array.from(fileSecondaryPhoto.files) : [];
      fileSecondaryPhoto.value = '';
      if (files.length === 0 || !btnUploadSecondaryPhoto) return;
      btnUploadSecondaryPhoto.disabled = true;
      try {
        for (const file of files) {
          if (secondaryPhotos.length >= 20) {
            modalInst.showError(i18n.t('raffles.error_secondary_limit'));
            break;
          }
          const uploadedUrl = await uploadRafflePhotoFile(file);
          if (uploadedUrl && !secondaryPhotos.includes(uploadedUrl)) {
            secondaryPhotos.push(uploadedUrl);
            renderSecondaryGrid();
          }
        }
      } finally {
        btnUploadSecondaryPhoto.disabled = false;
      }
    });

    syncMainPhotoPreview();
    renderSecondaryGrid();
    currencyDd = setupDesktopDropdown(modalInst.body.querySelector('[data-ref="dropdown-raffle-currency"]'));
    statusDd = setupDesktopDropdown(modalInst.body.querySelector('[data-ref="dropdown-raffle-status"]'));
  };

  btnToggleSearch?.addEventListener('click', () => {
    const isHidden = searchToolbar?.classList.contains('is-hidden');
    searchToolbar?.classList.toggle('is-hidden', !isHidden);
    btnToggleSearch.classList.toggle('is-active', Boolean(isHidden));
    if (isHidden) {
      searchInput?.focus();
    } else if (searchQuery) {
      searchQuery = '';
      if (searchInput) searchInput.value = '';
      btnClearSearch?.classList.add('is-hidden');
      void loadRaffles();
    }
  });

  searchInput?.addEventListener('input', () => {
    const val = (searchInput.value || '').trim();
    btnClearSearch?.classList.toggle('is-hidden', !val);
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      searchQuery = val;
      void loadRaffles();
    }, 250);
  });

  btnClearSearch?.addEventListener('click', () => {
    if (searchInput) searchInput.value = '';
    btnClearSearch.classList.add('is-hidden');
    searchQuery = '';
    void loadRaffles();
    searchInput?.focus();
  });

  btnRefresh?.addEventListener('click', () => {
    void loadRaffles();
  });

  btnCreate?.addEventListener('click', () => {
    void openRaffleModal(null);
  });

  btnEdit?.addEventListener('click', () => {
    const selected = getSelectedRaffle();
    if (selected) void openRaffleModal(selected);
  });

  const removeDynamicSubBlocks = () => {
    mainWrapper?.querySelectorAll('[data-ref="banks-block"], [data-ref="payments-block"], [data-ref="users-block"], [data-ref="permissions-block"], [data-ref="audit-block"], [data-ref="backups-block"]').forEach((el) => el.remove());
  };

  const showRafflesTab = () => {
    removeDynamicSubBlocks();
    rafflesBlock?.classList.remove('is-hidden');
    setActiveNavSection('raffles');
    setAvatarMenuOpen(false);
    if (window.innerWidth <= 768) setDrawerOpen(false);
    void loadRaffles();
  };

  const getOrderStatusBadgeClass = (status) => {
    if (status === 'approved') return 'component-badge--success';
    if (status === 'in_review') return 'component-badge--info';
    if (status === 'attention') return 'component-badge--danger';
    if (status === 'unpaid') return 'component-badge--warning';
    return '';
  };

  const openBankAccountModal = (existing = null, onSaved = () => {}) => {
    const isEdit = Boolean(existing);
    const channel = existing?.channel || 'transfer';

    const channelDropdownHtml = renderDropdownFieldHtml({
      dataRef: 'dropdown-bank-channel',
      label: i18n.t('banks.field_channel'),
      options: [
        { label: i18n.t('banks.channel_transfer'), value: 'transfer' },
        { label: i18n.t('banks.channel_cash'), value: 'cash_deposit' },
      ],
      selectedValue: channel,
    });

    const bodyHtml = `
      <div class="component-form-stack" data-ref="bank-form">
        <div class="component-form-grid component-form-grid--2">
          ${channelDropdownHtml}
          <label class="component-field">
            <input type="text" class="component-field__input" data-ref="input-bank-name" maxlength="100" placeholder=" " value="${escapeHtml(existing?.bank_name || '')}" />
            <span class="component-field__label">${escapeHtml(i18n.t('banks.field_bank_name'))}</span>
          </label>
        </div>

        <label class="component-field" data-ref="wrap-bank-holder">
          <input type="text" class="component-field__input" data-ref="input-bank-holder" maxlength="150" placeholder=" " value="${escapeHtml(existing?.holder_name || '')}" />
          <span class="component-field__label">${escapeHtml(i18n.t('banks.field_holder_name'))}</span>
        </label>

        <label class="component-field">
          <input type="text" class="component-field__input" data-ref="input-bank-card" maxlength="25" placeholder=" " value="${escapeHtml(existing?.card_number || '')}" />
          <span class="component-field__label">${escapeHtml(i18n.t('banks.field_card_number'))}</span>
        </label>

        <div class="component-form-grid component-form-grid--2" data-ref="wrap-transfer-only">
          <label class="component-field">
            <input type="text" class="component-field__input" data-ref="input-bank-clabe" maxlength="24" placeholder=" " value="${escapeHtml(existing?.clabe || '')}" />
            <span class="component-field__label">${escapeHtml(i18n.t('banks.field_clabe'))}</span>
          </label>
          <label class="component-field">
            <input type="text" class="component-field__input" data-ref="input-bank-account" maxlength="24" placeholder=" " value="${escapeHtml(existing?.account_number || '')}" />
            <span class="component-field__label">${escapeHtml(i18n.t('banks.field_account_number'))}</span>
          </label>
        </div>

        <div class="component-form-grid component-form-grid--2">
          <label class="component-switch-row">
            <span class="component-switch-row__label">${escapeHtml(i18n.t('banks.field_active'))}</span>
            <span class="component-switch">
              <input type="checkbox" data-ref="input-bank-active"${existing ? (existing.is_active ? ' checked' : '') : ' checked'} />
              <span class="component-switch__slider"></span>
            </span>
          </label>
          <label class="component-switch-row">
            <span class="component-switch-row__label">${escapeHtml(i18n.t('banks.field_saturated'))}</span>
            <span class="component-switch">
              <input type="checkbox" data-ref="input-bank-saturated"${existing?.is_saturated ? ' checked' : ''} />
              <span class="component-switch__slider"></span>
            </span>
          </label>
        </div>
      </div>
    `;

    let channelDd = null;

    const modalInst = window.openModal({
      bodyHtml,
      confirmClass: 'component-button--black',
      confirmText: i18n.t('common.save'),
      description: isEdit ? i18n.t('banks.modal_edit_desc') : i18n.t('banks.modal_create_desc'),
      onClose: () => {
        channelDd?.destroy();
      },
      onConfirm: async (inst) => {
        inst.clearError();
        const ch = channelDd?.getValue() || 'transfer';
        const bankName = (inst.body.querySelector('[data-ref="input-bank-name"]')?.value || '').trim();
        const holderName = (inst.body.querySelector('[data-ref="input-bank-holder"]')?.value || '').trim();
        const cardNumber = (inst.body.querySelector('[data-ref="input-bank-card"]')?.value || '').trim();
        const clabe = (inst.body.querySelector('[data-ref="input-bank-clabe"]')?.value || '').trim();
        const accountNumber = (inst.body.querySelector('[data-ref="input-bank-account"]')?.value || '').trim();
        const isActive = Boolean(inst.body.querySelector('[data-ref="input-bank-active"]')?.checked);
        const isSaturated = Boolean(inst.body.querySelector('[data-ref="input-bank-saturated"]')?.checked);

        if (bankName.length < 2) {
          inst.showError(i18n.t('banks.error_bank_name'));
          return false;
        }
        if (ch === 'cash_deposit' && !cardNumber) {
          inst.showError(i18n.t('banks.error_card_required'));
          return false;
        }
        if (ch === 'transfer' && holderName.length < 2) {
          inst.showError(i18n.t('banks.error_holder_required'));
          return false;
        }
        if (ch === 'transfer' && !cardNumber && !clabe && !accountNumber) {
          inst.showError(i18n.t('banks.error_transfer_detail'));
          return false;
        }

        const payload = {
          account_number: ch === 'transfer' ? (accountNumber || null) : null,
          bank_name: bankName,
          card_number: cardNumber || null,
          channel: ch,
          clabe: ch === 'transfer' ? (clabe || null) : null,
          holder_name: holderName || null,
          is_active: isActive,
          is_saturated: isSaturated,
        };

        const res = isEdit && existing
          ? await desktopApi('PATCH', `/api/bank-accounts/${encodeURIComponent(existing.uuid)}`, payload)
          : await desktopApi('POST', '/api/bank-accounts', payload);

        if (handleSessionExpiredIfNeeded(res)) return true;
        if (!res.ok) {
          inst.showError(resolveApiErrorMessage(res, 'banks.error_save'));
          return false;
        }

        window.toast?.success(isEdit ? i18n.t('banks.updated_success') : i18n.t('banks.created_success'));
        onSaved();
        return true;
      },
      size: 'md',
      title: isEdit ? i18n.t('banks.modal_edit_title') : i18n.t('banks.modal_create_title'),
    });

    const transferOnlyWrap = modalInst.body.querySelector('[data-ref="wrap-transfer-only"]');
    const syncChannelFields = (val) => {
      const isCash = val === 'cash_deposit';
      transferOnlyWrap?.classList.toggle('is-hidden', isCash);
    };
    channelDd = setupDesktopDropdown(
      modalInst.body.querySelector('[data-ref="dropdown-bank-channel"]'),
      (val) => syncChannelFields(val)
    );
    syncChannelFields(channel);
  };

  const showBankAccountsTab = async () => {
    if (!mainWrapper) return;
    removeDynamicSubBlocks();
    rafflesBlock?.classList.add('is-hidden');
    setActiveNavSection('banks');
    setAvatarMenuOpen(false);
    if (window.innerWidth <= 768) setDrawerOpen(false);

    const block = document.createElement('div');
    block.className = 'component-block component-block--flush';
    block.setAttribute('data-ref', 'banks-block');
    block.innerHTML = `
      <div class="component-block__header">
        <div class="component-title-badge" data-ref="banks-title-badge">
          <h1 class="component-title-badge__text">${escapeHtml(i18n.t('banks.title'))}</h1>
          <span class="component-badge component-badge--sm" data-ref="banks-count-badge">0</span>
          <span class="component-badge component-badge--sm is-hidden" data-ref="banks-selected-badge"></span>
        </div>
        <div class="component-block__actions">
          <div class="component-group component-group--actions is-hidden" data-ref="banks-selection-actions">
            <button type="button" class="component-button component-button--h36 component-button--secondary component-button--icon-only${hasPerm('bank_accounts.update') ? '' : ' is-hidden'}" data-ref="btn-edit-bank" aria-label="${escapeHtml(i18n.t('common.edit'))}" title="${escapeHtml(i18n.t('common.edit'))}">
              ${ICON_EDIT}
            </button>
            <button type="button" class="component-button component-button--h36 component-button--danger component-button--icon-only${hasPerm('bank_accounts.delete') ? '' : ' is-hidden'}" data-ref="btn-delete-bank" aria-label="${escapeHtml(i18n.t('common.delete'))}" title="${escapeHtml(i18n.t('common.delete'))}">
              ${ICON_DELETE}
            </button>
            <button type="button" class="component-button component-button--h36 component-button--secondary component-button--icon-only" data-ref="btn-clear-bank-sel" aria-label="${escapeHtml(i18n.t('common.close'))}" title="${escapeHtml(i18n.t('common.close'))}">
              ${ICON_CLOSE}
            </button>
          </div>
          <div class="component-group component-group--actions" data-ref="banks-default-actions">
            <button type="button" class="component-button component-button--h40 component-button--icon-only" data-ref="btn-toggle-bank-search" aria-label="${escapeHtml(i18n.t('common.search'))}" title="${escapeHtml(i18n.t('common.search'))}">
              ${ICON_SEARCH}
            </button>
            <button type="button" class="component-button component-button--h40 component-button--icon-only" data-ref="btn-refresh-banks" aria-label="${escapeHtml(i18n.t('common.refresh'))}" title="${escapeHtml(i18n.t('common.refresh'))}">
              ${ICON_REFRESH}
            </button>
            <button type="button" class="component-button component-button--h40 component-button--black component-button--icon-only${hasPerm('bank_accounts.create') ? '' : ' is-hidden'}" data-ref="btn-create-bank" aria-label="${escapeHtml(i18n.t('banks.action_create'))}" title="${escapeHtml(i18n.t('banks.action_create'))}">
              ${ICON_ADD}
            </button>
          </div>
        </div>
      </div>

      <div class="component-floating-search is-hidden" data-ref="banks-search-toolbar">
        <div class="component-floating-search__inner">
          <div class="component-search component-search--floating">
            <div class="component-search__icon">${ICON_SEARCH}</div>
            <div class="component-search__input-box">
              <input class="component-search__input" data-ref="banks-search-input" type="text" maxlength="100" autocomplete="off" placeholder="${escapeHtml(i18n.t('banks.search_placeholder'))}" />
            </div>
            <button type="button" class="component-button component-button--h34 component-button--icon-only is-hidden" data-ref="btn-clear-bank-search" aria-label="${escapeHtml(i18n.t('common.clear_search'))}">
              ${ICON_CLOSE}
            </button>
          </div>
        </div>
      </div>

      <div class="component-block__scrollable">
        <div class="component-table-wrapper component-table-wrapper--flush">
          <table class="component-table component-table--flush" data-ref="banks-table">
            <thead>
              <tr>
                <th class="component-table__cell--pl20">${escapeHtml(i18n.t('banks.col_bank'))}</th>
                <th>${escapeHtml(i18n.t('banks.col_channel'))}</th>
                <th>${escapeHtml(i18n.t('banks.col_holder'))}</th>
                <th>${escapeHtml(i18n.t('banks.col_details'))}</th>
                <th class="component-table__cell--pr20">${escapeHtml(i18n.t('banks.col_status'))}</th>
              </tr>
            </thead>
            <tbody data-ref="banks-tbody"></tbody>
          </table>
          <div class="component-empty-state is-hidden" data-ref="banks-empty-state">
            <div class="component-empty-state__icon">${ICON_BANK}</div>
            <h2 class="component-empty-state__title" data-ref="banks-empty-title">${escapeHtml(i18n.t('banks.empty_title'))}</h2>
            <p class="component-empty-state__desc" data-ref="banks-empty-desc">${escapeHtml(i18n.t('banks.empty_desc'))}</p>
          </div>
        </div>
      </div>
    `;

    mainWrapper.appendChild(block);

    const banksTbody = block.querySelector('[data-ref="banks-tbody"]');
    const banksTable = block.querySelector('[data-ref="banks-table"]');
    const banksEmpty = block.querySelector('[data-ref="banks-empty-state"]');
    const banksEmptyTitle = block.querySelector('[data-ref="banks-empty-title"]');
    const banksEmptyDesc = block.querySelector('[data-ref="banks-empty-desc"]');
    const banksCountBadge = block.querySelector('[data-ref="banks-count-badge"]');
    const banksSelectedBadge = block.querySelector('[data-ref="banks-selected-badge"]');
    const banksSelActions = block.querySelector('[data-ref="banks-selection-actions"]');
    const banksDefActions = block.querySelector('[data-ref="banks-default-actions"]');
    const btnToggleBankSearch = block.querySelector('[data-ref="btn-toggle-bank-search"]');
    const banksSearchToolbar = block.querySelector('[data-ref="banks-search-toolbar"]');
    const banksSearchInput = block.querySelector('[data-ref="banks-search-input"]');
    const btnClearBankSearch = block.querySelector('[data-ref="btn-clear-bank-search"]');

    let accounts = [];
    let selectedBankUuid = null;
    let bankSearchQuery = '';

    const getFilteredBanks = () => {
      if (!bankSearchQuery) return accounts;
      const q = bankSearchQuery.toLowerCase();
      return accounts.filter((acc) => {
        const channelText = acc.channel === 'cash_deposit'
          ? i18n.t('banks.channel_cash')
          : i18n.t('banks.channel_transfer');
        return [
          acc.bank_name,
          acc.holder_name,
          acc.card_number,
          acc.clabe,
          acc.account_number,
          channelText,
        ]
          .filter(Boolean)
          .some((val) => String(val).toLowerCase().includes(q));
      });
    };

    const getSelectedBank = () => accounts.find((a) => a.uuid === selectedBankUuid) || null;

    const syncBankSelection = () => {
      const hasSel = Boolean(getSelectedBank());
      banksSelActions?.classList.toggle('is-hidden', !hasSel);
      banksDefActions?.classList.toggle('is-hidden', hasSel);
      if (banksSelectedBadge) {
        if (hasSel) {
          banksSelectedBadge.textContent = i18n.t('raffles.selected_count', { count: 1 });
          banksSelectedBadge.classList.remove('is-hidden');
        } else {
          banksSelectedBadge.classList.add('is-hidden');
        }
      }
      banksTbody?.querySelectorAll('tr[data-bank-uuid]').forEach((row) => {
        row.classList.toggle('is-selected', row.getAttribute('data-bank-uuid') === selectedBankUuid);
      });
    };

    const renderBanks = () => {
      const displayed = getFilteredBanks();
      if (banksCountBadge) banksCountBadge.textContent = String(displayed.length);
      if (displayed.length === 0) {
        if (banksTbody) banksTbody.innerHTML = '';
        banksTable?.classList.add('is-hidden');
        if (banksEmptyTitle) {
          banksEmptyTitle.textContent = bankSearchQuery
            ? i18n.t('banks.empty_search_title')
            : i18n.t('banks.empty_title');
        }
        if (banksEmptyDesc) {
          banksEmptyDesc.textContent = bankSearchQuery
            ? i18n.t('banks.empty_search_desc')
            : i18n.t('banks.empty_desc');
        }
        banksEmpty?.classList.remove('is-hidden');
        syncBankSelection();
        return;
      }
      banksEmpty?.classList.add('is-hidden');
      banksTable?.classList.remove('is-hidden');

      if (banksTbody) {
        banksTbody.innerHTML = displayed
          .map((acc) => {
            const channelText = acc.channel === 'cash_deposit'
              ? i18n.t('banks.channel_cash')
              : i18n.t('banks.channel_transfer');
            const detailParts = [];
            if (acc.card_number) detailParts.push(`${i18n.t('banks.detail_card')}: ${acc.card_number}`);
            if (acc.clabe) detailParts.push(`${i18n.t('banks.detail_clabe')}: ${acc.clabe}`);
            if (acc.account_number) detailParts.push(`${i18n.t('banks.detail_account')}: ${acc.account_number}`);

            const badges = [];
            badges.push(
              acc.is_active
                ? `<span class="component-badge component-badge--sm component-badge--success">${escapeHtml(i18n.t('banks.status_active'))}</span>`
                : `<span class="component-badge component-badge--sm">${escapeHtml(i18n.t('banks.status_inactive'))}</span>`
            );
            if (acc.is_saturated) {
              badges.push(`<span class="component-badge component-badge--sm component-badge--warning">${escapeHtml(i18n.t('banks.status_saturated'))}</span>`);
            }

            return `
              <tr data-bank-uuid="${escapeHtml(acc.uuid)}">
                <td class="component-table__cell--pl20"><span class="component-badge component-badge--sm">${escapeHtml(acc.bank_name)}</span></td>
                <td><span class="component-badge component-badge--sm">${escapeHtml(channelText)}</span></td>
                <td><span class="component-badge component-badge--sm">${escapeHtml(acc.holder_name || '—')}</span></td>
                <td><span class="component-badge component-badge--sm">${escapeHtml(detailParts.join(' · ') || '—')}</span></td>
                <td class="component-table__cell--pr20">${badges.join(' ')}</td>
              </tr>
            `;
          })
          .join('');

        banksTbody.querySelectorAll('tr[data-bank-uuid]').forEach((row) => {
          row.addEventListener('click', () => {
            const uuid = row.getAttribute('data-bank-uuid');
            selectedBankUuid = selectedBankUuid === uuid ? null : uuid;
            syncBankSelection();
          });
          row.addEventListener('dblclick', () => {
            const target = accounts.find((a) => a.uuid === row.getAttribute('data-bank-uuid'));
            if (target) openBankAccountModal(target, () => void loadBanks());
          });
        });
      }
      syncBankSelection();
    };

    btnToggleBankSearch?.addEventListener('click', () => {
      const isHidden = banksSearchToolbar?.classList.contains('is-hidden');
      banksSearchToolbar?.classList.toggle('is-hidden', !isHidden);
      btnToggleBankSearch.classList.toggle('is-active', Boolean(isHidden));
      if (isHidden) {
        banksSearchInput?.focus();
      } else if (bankSearchQuery) {
        bankSearchQuery = '';
        if (banksSearchInput) banksSearchInput.value = '';
        btnClearBankSearch?.classList.add('is-hidden');
        renderBanks();
      }
    });

    banksSearchInput?.addEventListener('input', () => {
      bankSearchQuery = (banksSearchInput.value || '').trim();
      btnClearBankSearch?.classList.toggle('is-hidden', !bankSearchQuery);
      renderBanks();
    });

    btnClearBankSearch?.addEventListener('click', () => {
      if (banksSearchInput) banksSearchInput.value = '';
      bankSearchQuery = '';
      btnClearBankSearch.classList.add('is-hidden');
      renderBanks();
      banksSearchInput?.focus();
    });

    const loadBanks = async () => {
      const res = await desktopApi('GET', '/api/bank-accounts');
      if (handleSessionExpiredIfNeeded(res)) return;
      if (!res.ok) {
        window.toast?.error(resolveApiErrorMessage(res, 'banks.error_load'));
        return;
      }
      accounts = Array.isArray(res.bank_accounts) ? res.bank_accounts : [];
      if (selectedBankUuid && !accounts.some((a) => a.uuid === selectedBankUuid)) {
        selectedBankUuid = null;
      }
      renderBanks();
    };

    block.querySelector('[data-ref="btn-refresh-banks"]')?.addEventListener('click', () => void loadBanks());
    block.querySelector('[data-ref="btn-create-bank"]')?.addEventListener('click', () => openBankAccountModal(null, () => void loadBanks()));
    block.querySelector('[data-ref="btn-edit-bank"]')?.addEventListener('click', () => {
      const sel = getSelectedBank();
      if (sel) openBankAccountModal(sel, () => void loadBanks());
    });
    block.querySelector('[data-ref="btn-clear-bank-sel"]')?.addEventListener('click', () => {
      selectedBankUuid = null;
      syncBankSelection();
    });
    block.querySelector('[data-ref="btn-delete-bank"]')?.addEventListener('click', () => {
      const sel = getSelectedBank();
      if (!sel) return;
      window.openDeleteConfirmModal({
        description: i18n.t('banks.delete_confirm_desc', { bank: sel.bank_name }),
        onConfirm: async (inst) => {
          const res = await desktopApi('DELETE', `/api/bank-accounts/${encodeURIComponent(sel.uuid)}`);
          if (handleSessionExpiredIfNeeded(res)) return true;
          if (!res.ok) {
            inst.showError(resolveApiErrorMessage(res, 'common.error'));
            return false;
          }
          selectedBankUuid = null;
          window.toast?.success(i18n.t('banks.deleted_success'));
          await loadBanks();
          return true;
        },
        title: i18n.t('banks.delete_confirm_title'),
      });
    });

    await loadBanks();
  };

  const openReviewPaymentModal = (order, onUpdated) => {
    const ticketsList = (order.tickets || [])
      .map((num) => `#${String(num).padStart(Math.max(3, String(order.raffle_ticket_count || 100).length), '0')}`)
      .join(', ');
    const channelLabel = order.payment_channel === 'cash_deposit'
      ? i18n.t('banks.channel_cash')
      : (order.payment_channel === 'transfer' ? i18n.t('banks.channel_transfer') : '—');
    const accountInfo = order.bank_account_label ? `${channelLabel} · ${order.bank_account_label}` : channelLabel;
    const receiptSectionHtml = order.receipt_url
      ? `<div class="component-review-receipt" data-ref="review-receipt-box"><span class="component-table__sub">${escapeHtml(i18n.t('payments.loading_receipt'))}</span></div>`
      : `<div class="component-review-receipt"><span class="component-table__sub">${escapeHtml(i18n.t('payments.no_receipt'))}</span></div>`;

    const bodyHtml = `
      <div class="component-form-stack" data-ref="review-payment-form">
        <div class="component-review-meta">
          <div class="component-review-meta__item">
            <span class="component-review-meta__label">${escapeHtml(i18n.t('payments.label_buyer'))}</span>
            <span class="component-review-meta__val">${escapeHtml(order.first_name)} ${escapeHtml(order.last_name)}</span>
          </div>
          <div class="component-review-meta__item">
            <span class="component-review-meta__label">${escapeHtml(i18n.t('payments.label_phone'))}</span>
            <span class="component-review-meta__val">${escapeHtml(order.phone)}</span>
          </div>
          <div class="component-review-meta__item">
            <span class="component-review-meta__label">${escapeHtml(i18n.t('payments.label_state'))}</span>
            <span class="component-review-meta__val">${escapeHtml(order.state_mx)}</span>
          </div>
          <div class="component-review-meta__item">
            <span class="component-review-meta__label">${escapeHtml(i18n.t('payments.label_total'))}</span>
            <span class="component-review-meta__val">${escapeHtml(formatPrice(order.total_amount, order.currency))}</span>
          </div>
          <div class="component-review-meta__item">
            <span class="component-review-meta__label">${escapeHtml(i18n.t('payments.label_tickets'))}</span>
            <span class="component-review-meta__val">${escapeHtml(ticketsList || '—')}</span>
          </div>
          <div class="component-review-meta__item">
            <span class="component-review-meta__label">${escapeHtml(i18n.t('payments.label_channel'))}</span>
            <span class="component-review-meta__val">${escapeHtml(accountInfo)}</span>
          </div>
        </div>

        ${receiptSectionHtml}

        <label class="component-field component-field--textarea">
          <textarea class="component-field__textarea" data-ref="input-review-note" maxlength="500" placeholder=" ">${escapeHtml(order.review_note || '')}</textarea>
          <span class="component-field__label">${escapeHtml(i18n.t('payments.field_note'))}</span>
        </label>

        <div class="component-review-actions">
          <button type="button" class="component-button component-button--h36 component-button--success" data-ref="btn-review-approve">
            ${escapeHtml(i18n.t('payments.action_approve'))}
          </button>
          <button type="button" class="component-button component-button--h36 component-button--warning" data-ref="btn-review-attention">
            ${escapeHtml(i18n.t('payments.action_attention'))}
          </button>
          <button type="button" class="component-button component-button--h36 component-button--danger" data-ref="btn-review-release">
            ${escapeHtml(i18n.t('payments.action_release'))}
          </button>
        </div>
      </div>
    `;

    const modalInst = window.openModal({
      bodyHtml,
      cancelText: i18n.t('common.close'),
      description: i18n.t('payments.modal_desc'),
      showCancel: true,
      showConfirm: false,
      size: 'md',
      title: i18n.t('payments.modal_title'),
    });

    const noteInput = modalInst.body.querySelector('[data-ref="input-review-note"]');
    const btnApprove = modalInst.body.querySelector('[data-ref="btn-review-approve"]');
    const btnAttention = modalInst.body.querySelector('[data-ref="btn-review-attention"]');
    const btnRelease = modalInst.body.querySelector('[data-ref="btn-review-release"]');
    const receiptBox = modalInst.body.querySelector('[data-ref="review-receipt-box"]');

    if (order.receipt_url && receiptBox) {
      void desktopApi('GET', `/api/admin/orders/${encodeURIComponent(order.uuid)}/receipt-data`).then((assetRes) => {
        if (!receiptBox.isConnected) return;
        if (!assetRes || !assetRes.ok || !assetRes.data_url) {
          receiptBox.innerHTML = `<span class="component-table__sub">${escapeHtml(i18n.t('payments.no_receipt'))}</span>`;
          return;
        }
        const mime = String(assetRes.content_type || order.receipt_mime || '').toLowerCase();
        const isImg = mime.startsWith('image/') && !mime.includes('heic') && !mime.includes('heif');
        receiptBox.innerHTML = `
          ${isImg ? `<img class="component-review-receipt__img" src="${assetRes.data_url}" alt="${escapeHtml(i18n.t('payments.col_receipt'))}" />` : ''}
          <a class="component-link" href="${assetRes.data_url}" download="comprobante-${escapeHtml(order.uuid.slice(0, 8))}">${escapeHtml(i18n.t('payments.action_open_receipt'))}</a>
        `;
      });
    }

    const submitDecision = async (status, successKey) => {
      modalInst.clearError();
      const note = (noteInput?.value || '').trim();
      if (status === 'attention' && note.length < 3) {
        modalInst.showError(i18n.t('payments.error_note_required'));
        return;
      }

      if (btnApprove) btnApprove.disabled = true;
      if (btnAttention) btnAttention.disabled = true;
      if (btnRelease) btnRelease.disabled = true;

      try {
        const res = await desktopApi('PATCH', `/api/orders/${encodeURIComponent(order.uuid)}/review`, {
          review_note: note || null,
          status,
        });
        if (handleSessionExpiredIfNeeded(res)) {
          modalInst.close();
          return;
        }
        if (!res.ok) {
          modalInst.showError(resolveApiErrorMessage(res, 'payments.error_review'));
          return;
        }
        window.toast?.success(i18n.t(successKey));
        modalInst.close();
        onUpdated();
      } finally {
        if (btnApprove) btnApprove.disabled = false;
        if (btnAttention) btnAttention.disabled = false;
        if (btnRelease) btnRelease.disabled = false;
      }
    };

    btnApprove?.addEventListener('click', () => void submitDecision('approved', 'payments.approved_success'));
    btnAttention?.addEventListener('click', () => void submitDecision('attention', 'payments.attention_success'));
    btnRelease?.addEventListener('click', () => void submitDecision('expired', 'payments.released_success'));
  };

  const showRafflePaymentsView = async (raffle) => {
    if (!mainWrapper || !raffle) return;
    removeDynamicSubBlocks();
    rafflesBlock?.classList.add('is-hidden');

    const block = document.createElement('div');
    block.className = 'component-block component-block--flush';
    block.setAttribute('data-ref', 'payments-block');
    block.innerHTML = `
      <div class="component-block__header">
        <div class="component-block__left">
          <button type="button" class="component-button component-button--h40 component-button--icon-only" data-ref="btn-payments-back" title="${escapeHtml(i18n.t('common.back'))}" aria-label="${escapeHtml(i18n.t('common.back'))}">
            ${ICON_ARROW_BACK}
          </button>
          <div class="component-title-badge">
            <h1 class="component-title-badge__text">${escapeHtml(i18n.t('payments.title', { name: raffle.name }))}</h1>
            <span class="component-badge component-badge--sm" data-ref="payments-count-badge">0</span>
          </div>
        </div>
        <div class="component-block__actions">
          <div class="component-group component-group--actions">
            <button type="button" class="component-button component-button--h40 component-button--icon-only" data-ref="btn-toggle-payments-search" title="${escapeHtml(i18n.t('common.search'))}" aria-label="${escapeHtml(i18n.t('common.search'))}">
              ${ICON_SEARCH}
            </button>
            <button type="button" class="component-button component-button--h40 component-button--icon-only" data-ref="btn-refresh-payments" title="${escapeHtml(i18n.t('common.refresh'))}" aria-label="${escapeHtml(i18n.t('common.refresh'))}">
              ${ICON_REFRESH}
            </button>
            <button type="button" class="component-button component-button--h40 component-button--secondary component-button--icon-only" data-ref="btn-payments-export-csv" title="${escapeHtml(i18n.t('payments.action_export_csv'))}" aria-label="${escapeHtml(i18n.t('payments.action_export_csv'))}">
              ${ICON_DOWNLOAD}
            </button>
            <button type="button" class="component-button component-button--h40 component-button--black component-button--icon-only${hasPerm('raffles.draw_winner') ? '' : ' is-hidden'}" data-ref="btn-payments-draw-winner" title="${escapeHtml(i18n.t('draw.action_open'))}" aria-label="${escapeHtml(i18n.t('draw.action_open'))}">
              ${ICON_TROPHY}
            </button>
          </div>
        </div>
      </div>

      <div class="component-floating-search is-hidden" data-ref="payments-search-toolbar">
        <div class="component-floating-search__inner">
          <div class="component-search component-search--floating">
            <div class="component-search__icon">${ICON_SEARCH}</div>
            <div class="component-search__input-box">
              <input type="text" class="component-search__input" data-ref="payments-search-input" maxlength="80" autocomplete="off" placeholder="${escapeHtml(i18n.t('payments.search_placeholder'))}" />
            </div>
            <button type="button" class="component-button component-button--h34 component-button--icon-only is-hidden" data-ref="btn-clear-payments-search" aria-label="${escapeHtml(i18n.t('common.clear_search'))}">
              ${ICON_CLOSE}
            </button>
          </div>
        </div>
      </div>

      <div class="component-filter-bar">
        <div class="component-filter-pills" data-ref="payments-filter-pills">
          <button type="button" class="component-button component-button--h34 component-button--black" data-status-filter="">${escapeHtml(i18n.t('payments.filter_all'))}</button>
          <button type="button" class="component-button component-button--h34 component-button--secondary" data-status-filter="in_review">${escapeHtml(i18n.t('payments.status_in_review'))}</button>
          <button type="button" class="component-button component-button--h34 component-button--secondary" data-status-filter="unpaid">${escapeHtml(i18n.t('payments.status_unpaid'))}</button>
          <button type="button" class="component-button component-button--h34 component-button--secondary" data-status-filter="approved">${escapeHtml(i18n.t('payments.status_approved'))}</button>
          <button type="button" class="component-button component-button--h34 component-button--secondary" data-status-filter="attention">${escapeHtml(i18n.t('payments.status_attention'))}</button>
          <button type="button" class="component-button component-button--h34 component-button--secondary" data-status-filter="expired">${escapeHtml(i18n.t('payments.status_expired'))}</button>
        </div>
      </div>

      <div class="component-block__scrollable">
        <div class="component-table-wrapper component-table-wrapper--flush">
          <table class="component-table component-table--flush" data-ref="payments-table">
            <thead>
              <tr>
                <th class="component-table__cell--pl20">${escapeHtml(i18n.t('payments.col_buyer'))}</th>
                <th>${escapeHtml(i18n.t('payments.col_tickets'))}</th>
                <th>${escapeHtml(i18n.t('payments.col_total'))}</th>
                <th>${escapeHtml(i18n.t('payments.col_account'))}</th>
                <th>${escapeHtml(i18n.t('payments.col_date'))}</th>
                <th>${escapeHtml(i18n.t('payments.col_receipt'))}</th>
                <th class="component-table__cell--pr20">${escapeHtml(i18n.t('payments.col_status'))}</th>
              </tr>
            </thead>
            <tbody data-ref="payments-tbody"></tbody>
          </table>
          <div class="component-empty-state is-hidden" data-ref="payments-empty-state">
            <div class="component-empty-state__icon">${ICON_PAYMENTS}</div>
            <h2 class="component-empty-state__title">${escapeHtml(i18n.t('payments.empty_title'))}</h2>
            <p class="component-empty-state__desc">${escapeHtml(i18n.t('payments.empty_desc'))}</p>
          </div>
        </div>
      </div>

      <div class="component-pagination-bar is-hidden" data-ref="payments-pagination">
        <span class="component-pagination-bar__info" data-ref="payments-pagination-info"></span>
        <div class="component-pagination-bar__actions">
          <button type="button" class="component-button component-button--h34 component-button--secondary" data-ref="btn-payments-prev">${escapeHtml(i18n.t('common.prev'))}</button>
          <button type="button" class="component-button component-button--h34 component-button--secondary" data-ref="btn-payments-next">${escapeHtml(i18n.t('common.next'))}</button>
        </div>
      </div>
    `;

    mainWrapper.appendChild(block);

    const paymentsTbody = block.querySelector('[data-ref="payments-tbody"]');
    const paymentsTable = block.querySelector('[data-ref="payments-table"]');
    const paymentsEmpty = block.querySelector('[data-ref="payments-empty-state"]');
    const paymentsCountBadge = block.querySelector('[data-ref="payments-count-badge"]');
    const btnTogglePaymentsSearch = block.querySelector('[data-ref="btn-toggle-payments-search"]');
    const paymentsSearchToolbar = block.querySelector('[data-ref="payments-search-toolbar"]');
    const paymentsSearchInput = block.querySelector('[data-ref="payments-search-input"]');
    const btnClearPaymentsSearch = block.querySelector('[data-ref="btn-clear-payments-search"]');
    const paginationBar = block.querySelector('[data-ref="payments-pagination"]');
    const paginationInfo = block.querySelector('[data-ref="payments-pagination-info"]');
    const btnPrevPage = block.querySelector('[data-ref="btn-payments-prev"]');
    const btnNextPage = block.querySelector('[data-ref="btn-payments-next"]');
    const btnExportCsv = block.querySelector('[data-ref="btn-payments-export-csv"]');
    const filterPills = block.querySelectorAll('[data-status-filter]');

    btnExportCsv?.addEventListener('click', async () => {
      btnExportCsv.disabled = true;
      try {
        const res = await desktopApi('GET', `/api/raffles/${encodeURIComponent(raffle.uuid)}/paid-tickets-export`);
        if (handleSessionExpiredIfNeeded(res)) return;
        if (!res.ok || typeof res.csv !== 'string') {
          window.toast?.error(resolveApiErrorMessage(res, 'payments.export_csv_error'));
          return;
        }
        if (Number(res.paid_count || 0) === 0) {
          window.toast?.info(i18n.t('payments.export_csv_empty'));
          return;
        }
        const blob = new Blob([res.csv], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = res.file_name || 'boletos_pagados.csv';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        window.toast?.success(i18n.t('payments.export_csv_success', { count: res.paid_count }));
      } finally {
        btnExportCsv.disabled = false;
      }
    });

    let orders = [];
    let activeStatusFilter = '';
    let activeSearch = '';
    let currentPage = 1;
    let totalPages = 1;
    let totalOrders = 0;
    let paymentsSearchTimer = null;

    const renderOrders = () => {
      if (paymentsCountBadge) paymentsCountBadge.textContent = String(totalOrders);
      if (paginationBar) {
        paginationBar.classList.toggle('is-hidden', totalPages <= 1);
      }
      if (paginationInfo) {
        paginationInfo.textContent = i18n.t('payments.pagination_info', {
          page: currentPage,
          total: totalOrders,
          totalPages,
        });
      }
      if (btnPrevPage) btnPrevPage.disabled = currentPage <= 1;
      if (btnNextPage) btnNextPage.disabled = currentPage >= totalPages;

      if (orders.length === 0) {
        if (paymentsTbody) paymentsTbody.innerHTML = '';
        paymentsTable?.classList.add('is-hidden');
        paymentsEmpty?.classList.remove('is-hidden');
        return;
      }
      paymentsEmpty?.classList.add('is-hidden');
      paymentsTable?.classList.remove('is-hidden');

      if (paymentsTbody) {
        paymentsTbody.innerHTML = orders
          .map((ord) => {
            const digits = Math.max(3, String(ord.raffle_ticket_count || 100).length);
            const ticketsText = (ord.tickets || []).map((n) => `#${String(n).padStart(digits, '0')}`).join(', ') || '—';
            const statusLabel = i18n.t(`payments.status_${ord.status}`);
            const statusClass = getOrderStatusBadgeClass(ord.status);
            const receiptBadge = ord.receipt_url
              ? `<span class="component-badge component-badge--sm component-badge--info">${escapeHtml(i18n.t('payments.receipt_attached'))}</span>`
              : `<span class="component-badge component-badge--sm">${escapeHtml(i18n.t('payments.receipt_none'))}</span>`;

            return `
              <tr data-order-uuid="${escapeHtml(ord.uuid)}">
                <td class="component-table__cell--pl20">
                  <div class="component-table__meta">
                    <span class="component-table__title">${escapeHtml(ord.first_name)} ${escapeHtml(ord.last_name)}</span>
                    <span class="component-table__sub">${escapeHtml(ord.phone)} · ${escapeHtml(ord.state_mx)}</span>
                  </div>
                </td>
                <td><span class="component-badge component-badge--sm">${escapeHtml(ticketsText)}</span></td>
                <td><span class="component-badge component-badge--sm">${escapeHtml(formatPrice(ord.total_amount, ord.currency))}</span></td>
                <td><span class="component-badge component-badge--sm">${escapeHtml(ord.bank_account_label || '—')}</span></td>
                <td><span class="component-badge component-badge--sm">${escapeHtml(formatDateTimeDisplay(ord.created_at))}</span></td>
                <td>${receiptBadge}</td>
                <td class="component-table__cell--pr20"><span class="component-badge component-badge--sm ${statusClass}">${escapeHtml(statusLabel)}</span></td>
              </tr>
            `;
          })
          .join('');

        paymentsTbody.querySelectorAll('tr[data-order-uuid]').forEach((row) => {
          row.addEventListener('click', () => {
            const uuid = row.getAttribute('data-order-uuid');
            const target = orders.find((o) => o.uuid === uuid);
            if (target) openReviewPaymentModal(target, () => void loadOrders());
          });
        });
      }
    };

    const loadOrders = async () => {
      const qs = new URLSearchParams();
      if (activeStatusFilter) qs.set('status', activeStatusFilter);
      if (activeSearch) qs.set('search', activeSearch);
      qs.set('page', String(currentPage));
      qs.set('limit', '50');
      const res = await desktopApi('GET', `/api/raffles/${encodeURIComponent(raffle.uuid)}/orders?${qs.toString()}`);
      if (handleSessionExpiredIfNeeded(res)) return;
      if (!res.ok) {
        window.toast?.error(resolveApiErrorMessage(res, 'payments.error_load'));
        return;
      }
      orders = Array.isArray(res.orders) ? res.orders : [];
      if (res.pagination) {
        currentPage = Number(res.pagination.page || 1);
        totalPages = Number(res.pagination.total_pages || 1);
        totalOrders = Number(res.pagination.total || orders.length);
      } else {
        totalPages = 1;
        totalOrders = orders.length;
      }
      renderOrders();
    };

    block.querySelector('[data-ref="btn-payments-back"]')?.addEventListener('click', showRafflesTab);
    block.querySelector('[data-ref="btn-payments-draw-winner"]')?.addEventListener('click', () => openDrawWinnerModal(raffle));
    block.querySelector('[data-ref="btn-refresh-payments"]')?.addEventListener('click', () => void loadOrders());

    btnTogglePaymentsSearch?.addEventListener('click', () => {
      const isHidden = paymentsSearchToolbar?.classList.contains('is-hidden');
      paymentsSearchToolbar?.classList.toggle('is-hidden', !isHidden);
      btnTogglePaymentsSearch.classList.toggle('is-active', Boolean(isHidden));
      if (isHidden) {
        paymentsSearchInput?.focus();
      } else if (activeSearch) {
        activeSearch = '';
        currentPage = 1;
        if (paymentsSearchInput) paymentsSearchInput.value = '';
        btnClearPaymentsSearch?.classList.add('is-hidden');
        void loadOrders();
      }
    });

    btnClearPaymentsSearch?.addEventListener('click', () => {
      if (paymentsSearchInput) paymentsSearchInput.value = '';
      activeSearch = '';
      currentPage = 1;
      btnClearPaymentsSearch.classList.add('is-hidden');
      void loadOrders();
      paymentsSearchInput?.focus();
    });

    btnPrevPage?.addEventListener('click', () => {
      if (currentPage > 1) {
        currentPage--;
        void loadOrders();
      }
    });

    btnNextPage?.addEventListener('click', () => {
      if (currentPage < totalPages) {
        currentPage++;
        void loadOrders();
      }
    });

    filterPills.forEach((pill) => {
      pill.addEventListener('click', () => {
        activeStatusFilter = pill.getAttribute('data-status-filter') || '';
        currentPage = 1;
        filterPills.forEach((p) => {
          const isAct = (p.getAttribute('data-status-filter') || '') === activeStatusFilter;
          p.classList.toggle('component-button--black', isAct);
          p.classList.toggle('component-button--secondary', !isAct);
        });
        void loadOrders();
      });
    });

    paymentsSearchInput?.addEventListener('input', () => {
      const val = (paymentsSearchInput.value || '').trim();
      btnClearPaymentsSearch?.classList.toggle('is-hidden', !val);
      if (paymentsSearchTimer) clearTimeout(paymentsSearchTimer);
      paymentsSearchTimer = setTimeout(() => {
        activeSearch = val;
        currentPage = 1;
        void loadOrders();
      }, 250);
    });

    await loadOrders();
  };

  const exportWinnerCardToPng = async (winner, formattedTicket, options = {}) => {
    const isGrandPrize = options.mode === 'grand_prize';
    const prizeLabel = String(options.prizeLabel || '').trim();
    const width = 840;
    const height = isGrandPrize ? 1230 : 900;
    const railW = 68;
    const accentColor = '#111827';
    const footerColor = '#dc2626';
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = accentColor;
    ctx.fillRect(0, 0, railW, height);
    ctx.fillRect(width - railW, 0, railW, height);

    const railText = isGrandPrize
      ? String(winner.raffle_name || 'SORTEOS CAPITAL').toUpperCase().slice(0, 38)
      : `${i18n.t('draw.ruletazo_rail')} · ${String(winner.raffle_name || 'SORTEOS CAPITAL').toUpperCase().slice(0, 24)}`;

    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 22px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.translate(railW / 2, height / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(railText, 0, 0);
    ctx.restore();

    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 22px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.translate(width - railW / 2, height / 2);
    ctx.rotate(Math.PI / 2);
    ctx.fillText(railText, 0, 0);
    ctx.restore();

    const innerX = railW;
    const innerW = width - railW * 2;

    ctx.fillStyle = '#111827';
    ctx.font = '900 30px "Segoe UI Black", "Arial Black", Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SORTEOS CAPITAL', width / 2, 48);

    const badgeText = isGrandPrize ? i18n.t('draw.grand_badge') : i18n.t('draw.ruletazo_badge');
    const badgeW = 460;
    const badgeH = 40;
    const badgeX = width / 2 - badgeW / 2;
    const badgeY = 76;
    ctx.fillStyle = accentColor;
    ctx.fillRect(badgeX, badgeY, badgeW, badgeH);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 18px Inter, Arial, sans-serif';
    ctx.fillText(badgeText, width / 2, badgeY + badgeH / 2 + 1);

    const drawDashedLine = (y) => {
      ctx.save();
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.moveTo(innerX + 12, y);
      ctx.lineTo(innerX + innerW - 12, y);
      ctx.stroke();
      ctx.restore();
    };

    drawDashedLine(136);

    ctx.fillStyle = '#111827';
    ctx.font = '800 30px Inter, Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(i18n.t('draw.card_ticket'), innerX + 28, 186);

    const boxW = 240;
    const boxH = 58;
    const boxX = innerX + innerW - boxW - 28;
    const boxY = 157;
    ctx.strokeStyle = '#16a34a';
    ctx.lineWidth = 6;
    ctx.strokeRect(boxX, boxY, boxW, boxH);
    ctx.fillStyle = footerColor;
    ctx.font = '800 34px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(formattedTicket, boxX + boxW / 2, boxY + boxH / 2 + 2);

    drawDashedLine(238);

    const rows = [
      [i18n.t('draw.card_raffle'), winner.raffle_name || '—'],
      [i18n.t('draw.card_first_name'), winner.first_name || '—'],
      [i18n.t('draw.card_last_name'), winner.last_name || '—'],
      [i18n.t('draw.card_state'), winner.state_mx || '—'],
      [i18n.t('draw.card_status'), i18n.t('draw.card_status_paid')],
      [i18n.t('draw.card_date'), formatDateTimeDisplay(winner.created_at)],
    ];
    if (!isGrandPrize && prizeLabel) {
      rows.unshift([i18n.t('draw.card_prize'), prizeLabel]);
    }

    let rowY = 286;
    for (const [label, value] of rows) {
      ctx.fillStyle = '#111827';
      ctx.font = '800 22px Inter, Arial, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(String(label).toUpperCase(), innerX + 28, rowY);

      ctx.fillStyle = footerColor;
      ctx.font = '800 22px Inter, Arial, sans-serif';
      ctx.fillText(String(value).toUpperCase().slice(0, 34), innerX + 210, rowY);
      rowY += 48;
    }

    if (isGrandPrize) {
      const photoX = innerX + 28;
      const photoW = innerW - 56;
      const photoY = 610;
      const photoH = 470;
      const photoR = 22;

      if (winner.main_photo_url) {
        try {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          await new Promise((resolve, reject) => {
            img.onload = resolve;
            img.onerror = reject;
            img.src = winner.main_photo_url;
          });
          const imgRatio = img.width / img.height;
          const boxRatio = photoW / photoH;
          let sx = 0;
          let sy = 0;
          let sw = img.width;
          let sh = img.height;
          if (imgRatio > boxRatio) {
            sw = img.height * boxRatio;
            sx = (img.width - sw) / 2;
          } else {
            sh = img.width / boxRatio;
            sy = (img.height - sh) / 2;
          }
          ctx.save();
          ctx.beginPath();
          ctx.roundRect(photoX, photoY, photoW, photoH, photoR);
          ctx.clip();
          ctx.drawImage(img, sx, sy, sw, sh, photoX, photoY, photoW, photoH);
          ctx.restore();
        } catch {}
      }

      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(photoX, photoY, photoW, photoH, photoR);
      ctx.stroke();

      ctx.fillStyle = footerColor;
      ctx.font = '800 28px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(i18n.t('draw.grand_footer'), width / 2, photoY + photoH + 68);
    } else {
      const calloutX = innerX + 28;
      const calloutW = innerW - 56;
      const calloutY = Math.max(rowY + 24, 636);
      const calloutH = 114;
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(calloutX, calloutY, calloutW, calloutH, 20);
      ctx.stroke();

      ctx.fillStyle = '#111827';
      ctx.font = '700 18px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const noteText = prizeLabel
        ? `${i18n.t('draw.card_prize').toUpperCase()} ${prizeLabel.toUpperCase()}`
        : i18n.t('draw.ruletazo_default_note');
      ctx.fillText(noteText.slice(0, 62), width / 2, calloutY + calloutH / 2);

      ctx.fillStyle = footerColor;
      ctx.font = '800 26px Inter, Arial, sans-serif';
      ctx.fillText(i18n.t('draw.ruletazo_footer'), width / 2, height - 62);
    }

    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, width - 6, height - 6);

    try {
      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = dataUrl;
      const prefix = isGrandPrize ? 'premio-mayor' : 'sorteo-especial';
      link.download = `${prefix}-boleto-${formattedTicket}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.toast?.success(i18n.t('draw.downloaded'));
    } catch {
      window.toast?.error(i18n.t('common.error'));
    }
  };

  const openDrawWinnerModal = (raffle) => {
    if (!raffle) return;
    const digits = Math.max(3, String(raffle.ticket_count || 100).length);

    const bodyHtml = `
      <div class="component-form-stack" data-ref="draw-winner-form">
        <div class="component-group component-group--actions" data-ref="draw-mode-switcher">
          <button type="button" class="component-button component-button--h36 component-button--black" data-draw-mode="ruletazo">
            <span>${escapeHtml(i18n.t('draw.mode_ruletazo'))}</span>
          </button>
          <button type="button" class="component-button component-button--h36 component-button--secondary" data-draw-mode="grand_prize">
            ${ICON_TROPHY}
            <span>${escapeHtml(i18n.t('draw.mode_grand_prize'))}</span>
          </button>
        </div>

        <div class="component-form-stack" data-ref="panel-mode-ruletazo">
          <div class="component-form-grid component-form-grid--2">
            <label class="component-field">
              <input type="datetime-local" class="component-field__input component-field__input--date" data-ref="input-draw-from" placeholder=" " />
              <span class="component-field__label">${escapeHtml(i18n.t('draw.field_date_from'))}</span>
            </label>
            <label class="component-field">
              <input type="datetime-local" class="component-field__input component-field__input--date" data-ref="input-draw-to" placeholder=" " />
              <span class="component-field__label">${escapeHtml(i18n.t('draw.field_date_to'))}</span>
            </label>
          </div>
          <label class="component-field">
            <input type="text" class="component-field__input" data-ref="input-ruletazo-prize" maxlength="80" placeholder=" " />
            <span class="component-field__label">${escapeHtml(i18n.t('draw.field_ruletazo_prize'))}</span>
          </label>
        </div>

        <div class="component-form-stack is-hidden" data-ref="panel-mode-grand">
          <label class="component-field">
            <input type="number" min="1" max="${escapeHtml(String(raffle.ticket_count || 10000000))}" step="1" class="component-field__input" data-ref="input-grand-ticket" placeholder=" " />
            <span class="component-field__label">${escapeHtml(i18n.t('draw.field_winning_ticket'))}</span>
          </label>
        </div>

        <div class="component-winner-actions">
          <button type="button" class="component-button component-button--h40 component-button--black" data-ref="btn-run-draw">
            ${ICON_TROPHY}
            <span data-ref="btn-run-draw-label">${escapeHtml(i18n.t('draw.action_run'))}</span>
          </button>
          <button type="button" class="component-button component-button--h40 component-button--secondary is-hidden" data-ref="btn-download-winner-png">
            <span>${escapeHtml(i18n.t('draw.action_download_png'))}</span>
          </button>
        </div>

        <div class="component-draw-stage is-hidden" data-ref="draw-spin-stage">
          <span class="component-draw-stage__number" data-ref="draw-spin-number">000</span>
          <span class="component-draw-stage__meta">${escapeHtml(i18n.t('draw.spinning'))}</span>
        </div>

        <div class="component-form-stack is-hidden" data-ref="draw-winner-result"></div>
      </div>
    `;

    const modalInst = window.openModal({
      bodyHtml,
      cancelText: i18n.t('common.close'),
      description: i18n.t('draw.modal_desc'),
      showCancel: true,
      showConfirm: false,
      size: 'md',
      title: i18n.t('draw.modal_title', { name: raffle.name }),
    });

    const modeButtons = modalInst.body.querySelectorAll('[data-draw-mode]');
    const panelRuletazo = modalInst.body.querySelector('[data-ref="panel-mode-ruletazo"]');
    const panelGrand = modalInst.body.querySelector('[data-ref="panel-mode-grand"]');
    const fromInput = modalInst.body.querySelector('[data-ref="input-draw-from"]');
    const toInput = modalInst.body.querySelector('[data-ref="input-draw-to"]');
    const prizeInput = modalInst.body.querySelector('[data-ref="input-ruletazo-prize"]');
    const grandTicketInput = modalInst.body.querySelector('[data-ref="input-grand-ticket"]');
    const runBtn = modalInst.body.querySelector('[data-ref="btn-run-draw"]');
    const runLabel = modalInst.body.querySelector('[data-ref="btn-run-draw-label"]');
    const downloadBtn = modalInst.body.querySelector('[data-ref="btn-download-winner-png"]');
    const spinStage = modalInst.body.querySelector('[data-ref="draw-spin-stage"]');
    const spinNumber = modalInst.body.querySelector('[data-ref="draw-spin-number"]');
    const resultWrap = modalInst.body.querySelector('[data-ref="draw-winner-result"]');

    let activeMode = 'ruletazo';
    let currentWinner = null;
    let currentFormattedTicket = '';
    let currentCardMode = 'ruletazo';
    let currentPrizeLabel = '';
    let isDrawing = false;

    const syncModeUi = () => {
      modeButtons.forEach((btn) => {
        const isCurrent = btn.getAttribute('data-draw-mode') === activeMode;
        btn.classList.toggle('component-button--black', isCurrent);
        btn.classList.toggle('component-button--secondary', !isCurrent);
      });
      panelRuletazo?.classList.toggle('is-hidden', activeMode !== 'ruletazo');
      panelGrand?.classList.toggle('is-hidden', activeMode !== 'grand_prize');
      if (runLabel) {
        runLabel.textContent = activeMode === 'grand_prize'
          ? i18n.t('draw.action_generate_grand')
          : i18n.t('draw.action_run');
      }
      modalInst.clearError();
      resultWrap?.classList.add('is-hidden');
      downloadBtn?.classList.add('is-hidden');
    };

    modeButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        if (isDrawing) return;
        activeMode = btn.getAttribute('data-draw-mode') || 'ruletazo';
        syncModeUi();
      });
    });

    const renderWinnerPreview = (w, formattedTicket, mode, prizeLabel) => {
      if (!resultWrap) return;
      const isGrand = mode === 'grand_prize';
      const railLabel = isGrand ? w.raffle_name : i18n.t('draw.ruletazo_rail');
      const badgeLabel = isGrand ? i18n.t('draw.grand_badge') : i18n.t('draw.ruletazo_badge');
      const footerLabel = isGrand ? i18n.t('draw.grand_footer') : i18n.t('draw.ruletazo_footer');
      const posterModifier = isGrand ? '' : ' component-winner-poster--ruletazo';
      const badgeModifier = isGrand ? 'component-winner-poster__badge--grand' : 'component-winner-poster__badge--ruletazo';
      const prizeRowHtml = !isGrand && prizeLabel
        ? `
          <div class="component-winner-poster__row">
            <span class="component-winner-poster__key">${escapeHtml(i18n.t('draw.card_prize'))}</span>
            <span class="component-winner-poster__val">${escapeHtml(prizeLabel)}</span>
          </div>
        `
        : '';
      const mediaOrCalloutHtml = isGrand
        ? (w.main_photo_url
            ? `<div class="component-winner-poster__photo-wrap"><img class="component-winner-poster__photo" src="${escapeHtml(w.main_photo_url)}" alt="${escapeHtml(w.raffle_name)}" /></div>`
            : '')
        : `<div class="component-winner-poster__callout">${escapeHtml(prizeLabel ? `${i18n.t('draw.card_prize')} ${prizeLabel}` : i18n.t('draw.ruletazo_default_note'))}</div>`;
      const metaLineHtml = !isGrand
        ? `<span class="component-draw-stage__meta" style="text-align:center;">${escapeHtml(i18n.t('draw.eligible_count', { count: w.eligible_tickets }))}</span>`
        : '';

      resultWrap.innerHTML = `
        ${metaLineHtml}
        <div class="component-winner-poster${posterModifier}" data-ref="winner-poster-card">
          <div class="component-winner-poster__rail component-winner-poster__rail--left">${escapeHtml(railLabel)}</div>
          <div class="component-winner-poster__body">
            <div class="component-winner-poster__brand">
              <img class="component-winner-poster__logo" src="/logo.svg" alt="${escapeHtml(i18n.t('auth.brand_alt'))}" />
              <span class="component-winner-poster__badge ${badgeModifier}">${escapeHtml(badgeLabel)}</span>
            </div>
            <div class="component-winner-poster__ticket-row">
              <span class="component-winner-poster__ticket-label">${escapeHtml(i18n.t('draw.card_ticket'))}</span>
              <span class="component-winner-poster__ticket-box">${escapeHtml(formattedTicket)}</span>
            </div>
            <div class="component-winner-poster__rows">
              ${prizeRowHtml}
              <div class="component-winner-poster__row">
                <span class="component-winner-poster__key">${escapeHtml(i18n.t('draw.card_raffle'))}</span>
                <span class="component-winner-poster__val">${escapeHtml(w.raffle_name)}</span>
              </div>
              <div class="component-winner-poster__row">
                <span class="component-winner-poster__key">${escapeHtml(i18n.t('draw.card_first_name'))}</span>
                <span class="component-winner-poster__val">${escapeHtml(w.first_name)}</span>
              </div>
              <div class="component-winner-poster__row">
                <span class="component-winner-poster__key">${escapeHtml(i18n.t('draw.card_last_name'))}</span>
                <span class="component-winner-poster__val">${escapeHtml(w.last_name)}</span>
              </div>
              <div class="component-winner-poster__row">
                <span class="component-winner-poster__key">${escapeHtml(i18n.t('draw.card_state'))}</span>
                <span class="component-winner-poster__val">${escapeHtml(w.state_mx)}</span>
              </div>
              <div class="component-winner-poster__row">
                <span class="component-winner-poster__key">${escapeHtml(i18n.t('draw.card_status'))}</span>
                <span class="component-winner-poster__val">${escapeHtml(i18n.t('draw.card_status_paid'))}</span>
              </div>
              <div class="component-winner-poster__row">
                <span class="component-winner-poster__key">${escapeHtml(i18n.t('draw.card_date'))}</span>
                <span class="component-winner-poster__val">${escapeHtml(formatDateTimeDisplay(w.created_at))}</span>
              </div>
            </div>
            ${mediaOrCalloutHtml}
            <div class="component-winner-poster__footer">${escapeHtml(footerLabel)}</div>
          </div>
          <div class="component-winner-poster__rail">${escapeHtml(railLabel)}</div>
        </div>
      `;
      resultWrap.classList.remove('is-hidden');
    };

    downloadBtn?.addEventListener('click', () => {
      if (currentWinner) {
        void exportWinnerCardToPng(currentWinner, currentFormattedTicket, {
          mode: currentCardMode,
          prizeLabel: currentPrizeLabel,
        });
      }
    });

    runBtn?.addEventListener('click', async () => {
      if (isDrawing) return;
      modalInst.clearError();

      if (activeMode === 'grand_prize') {
        const ticketNum = Number((grandTicketInput?.value || '').trim());
        if (!Number.isInteger(ticketNum) || ticketNum < 1) {
          modalInst.showError(i18n.t('draw.error_invalid_ticket'));
          return;
        }
        isDrawing = true;
        runBtn.disabled = true;
        downloadBtn?.classList.add('is-hidden');
        resultWrap?.classList.add('is-hidden');
        try {
          const res = await desktopApi('GET', `/api/raffles/${encodeURIComponent(raffle.uuid)}/winner-ticket/${encodeURIComponent(String(ticketNum))}`);
          if (handleSessionExpiredIfNeeded(res)) {
            modalInst.close();
            return;
          }
          if (!res.ok || !res.winner) {
            modalInst.showError(resolveApiErrorMessage(res, 'draw.error_ticket_not_paid'));
            return;
          }
          const w = res.winner;
          const ticketDigits = Math.max(3, String(w.raffle_ticket_count || raffle.ticket_count || 100).length);
          const formattedTicket = String(w.ticket_number).padStart(ticketDigits, '0');
          currentWinner = w;
          currentFormattedTicket = formattedTicket;
          currentCardMode = 'grand_prize';
          currentPrizeLabel = '';
          renderWinnerPreview(w, formattedTicket, 'grand_prize', '');
          downloadBtn?.classList.remove('is-hidden');
        } finally {
          isDrawing = false;
          runBtn.disabled = false;
        }
        return;
      }

      isDrawing = true;
      runBtn.disabled = true;
      downloadBtn?.classList.add('is-hidden');
      resultWrap?.classList.add('is-hidden');
      spinStage?.classList.remove('is-hidden');

      const spinTimer = setInterval(() => {
        if (spinNumber) {
          const rand = Math.floor(Math.random() * Math.max(1, raffle.ticket_count || 100)) + 1;
          spinNumber.textContent = String(rand).padStart(digits, '0');
        }
      }, 55);

      try {
        const [res] = await Promise.all([
          desktopApi('POST', `/api/raffles/${encodeURIComponent(raffle.uuid)}/draw-winner`, {
            date_from: localDateTimeToUtcIso(fromInput?.value || '') || null,
            date_to: localDateTimeToUtcIso(toInput?.value || '') || null,
          }),
          new Promise((resolve) => setTimeout(resolve, 900)),
        ]);

        clearInterval(spinTimer);
        spinStage?.classList.add('is-hidden');

        if (handleSessionExpiredIfNeeded(res)) {
          modalInst.close();
          return;
        }
        if (!res.ok || !res.winner) {
          modalInst.showError(resolveApiErrorMessage(res, 'draw.error_draw'));
          return;
        }

        const w = res.winner;
        const ticketDigits = Math.max(3, String(w.raffle_ticket_count || raffle.ticket_count || 100).length);
        const formattedTicket = String(w.ticket_number).padStart(ticketDigits, '0');
        const prizeLabel = (prizeInput?.value || '').trim();
        currentWinner = w;
        currentFormattedTicket = formattedTicket;
        currentCardMode = 'ruletazo';
        currentPrizeLabel = prizeLabel;

        renderWinnerPreview(w, formattedTicket, 'ruletazo', prizeLabel);
        downloadBtn?.classList.remove('is-hidden');
        if (runLabel) runLabel.textContent = i18n.t('draw.action_run_again');
      } finally {
        clearInterval(spinTimer);
        spinStage?.classList.add('is-hidden');
        isDrawing = false;
        runBtn.disabled = false;
      }
    });
  };

  const showUsersTab = async () => {
    if (!mainWrapper) return;
    removeDynamicSubBlocks();
    rafflesBlock?.classList.add('is-hidden');
    setActiveNavSection('users');
    setAvatarMenuOpen(false);
    if (window.innerWidth <= 768) setDrawerOpen(false);

    const canReadUsers = hasPerm('users.read');
    const canEditUsers = hasPerm('users.manage');
    const canReadRequests = hasPerm('registration_requests.read');
    const canReviewRequests = hasPerm('registration_requests.review');
    let activeSubTab = canReadUsers ? 'users' : 'requests';

    const block = document.createElement('div');
    block.className = 'component-block component-block--flush';
    block.setAttribute('data-ref', 'users-block');
    block.innerHTML = `
      <div class="component-block__header">
        <div class="component-title-badge" data-ref="users-title-badge">
          <h1 class="component-title-badge__text">${escapeHtml(i18n.t('users.title'))}</h1>
          <span class="component-badge component-badge--sm" data-ref="users-count-badge">0</span>
        </div>
        <div class="component-block__actions">
          <div class="component-group component-group--actions" data-ref="users-subtab-actions">
            <button type="button" class="component-button component-button--h36 ${activeSubTab === 'users' ? 'component-button--black' : 'component-button--secondary'}${canReadUsers ? '' : ' is-hidden'}" data-ref="btn-subtab-users">
              <span>${escapeHtml(i18n.t('users.tab_label'))}</span>
            </button>
            <button type="button" class="component-button component-button--h36 ${activeSubTab === 'requests' ? 'component-button--black' : 'component-button--secondary'}${canReadRequests ? '' : ' is-hidden'}" data-ref="btn-subtab-requests">
              <span>${escapeHtml(i18n.t('requests.tab_label'))}</span>
            </button>
            <button type="button" class="component-button component-button--h36 component-button--icon-only" data-ref="btn-refresh-users" aria-label="${escapeHtml(i18n.t('common.refresh'))}" title="${escapeHtml(i18n.t('common.refresh'))}">
              ${ICON_REFRESH}
            </button>
          </div>
        </div>
      </div>
      <div class="component-block__scrollable" data-ref="users-scrollable">
        <div class="component-table-wrapper component-table-wrapper--flush">
          <table class="component-table component-table--flush" data-ref="users-table">
            <thead data-ref="users-thead"></thead>
            <tbody data-ref="users-tbody"></tbody>
          </table>
          <div class="component-empty-state is-hidden" data-ref="users-empty-state">
            <div class="component-empty-state__icon">${ICON_USERS}</div>
            <h2 class="component-empty-state__title" data-ref="users-empty-title"></h2>
            <p class="component-empty-state__desc" data-ref="users-empty-desc"></p>
          </div>
        </div>
      </div>
    `;
    mainWrapper.appendChild(block);

    const countBadgeEl = block.querySelector('[data-ref="users-count-badge"]');
    const btnSubUsers = block.querySelector('[data-ref="btn-subtab-users"]');
    const btnSubRequests = block.querySelector('[data-ref="btn-subtab-requests"]');
    const btnRefreshUsers = block.querySelector('[data-ref="btn-refresh-users"]');
    const tableElUsers = block.querySelector('[data-ref="users-table"]');
    const theadEl = block.querySelector('[data-ref="users-thead"]');
    const tbodyEl = block.querySelector('[data-ref="users-tbody"]');
    const emptyEl = block.querySelector('[data-ref="users-empty-state"]');
    const emptyTitleEl = block.querySelector('[data-ref="users-empty-title"]');
    const emptyDescEl = block.querySelector('[data-ref="users-empty-desc"]');

    const syncSubTabButtons = () => {
      if (btnSubUsers) {
        btnSubUsers.classList.toggle('component-button--black', activeSubTab === 'users');
        btnSubUsers.classList.toggle('component-button--secondary', activeSubTab !== 'users');
      }
      if (btnSubRequests) {
        btnSubRequests.classList.toggle('component-button--black', activeSubTab === 'requests');
        btnSubRequests.classList.toggle('component-button--secondary', activeSubTab !== 'requests');
      }
    };

    const openEditUserModal = (user) => {
      const roleDdHtml = renderDropdownFieldHtml({
        dataRef: 'dropdown-user-role',
        label: i18n.t('users.field_role'),
        options: [
          { label: i18n.t('roles.superadmin'), value: 'superadmin' },
          { label: i18n.t('roles.admin'), value: 'admin' },
          { label: i18n.t('roles.moderator'), value: 'moderator' },
        ],
        selectedValue: user.role || 'moderator',
      });
      const statusDdHtml = renderDropdownFieldHtml({
        dataRef: 'dropdown-user-status',
        label: i18n.t('users.field_status'),
        options: [
          { label: i18n.t('users.status_active'), value: 'active' },
          { label: i18n.t('users.status_disabled'), value: 'disabled' },
          { label: i18n.t('users.status_suspended'), value: 'suspended' },
        ],
        selectedValue: user.status || 'active',
      });

      let roleDd = null;
      let statusDd = null;
      const modalInst = window.openModal({
        bodyHtml: `<div class="component-form-stack">${roleDdHtml}${statusDdHtml}</div>`,
        cancelText: i18n.t('common.cancel'),
        confirmText: i18n.t('common.save'),
        description: i18n.t('users.modal_edit_desc', { username: user.username }),
        onConfirm: async (inst) => {
          const res = await desktopApi('PATCH', `/api/admin/users/${encodeURIComponent(user.uuid)}`, {
            role: roleDd ? roleDd.getValue() : user.role,
            status: statusDd ? statusDd.getValue() : user.status,
          });
          if (handleSessionExpiredIfNeeded(res)) return true;
          if (!res.ok) {
            inst.showError(resolveApiErrorMessage(res, 'users.error_save'));
            return false;
          }
          window.toast?.success(i18n.t('users.updated_success'));
          await loadSubTabData();
          return true;
        },
        size: 'sm',
        title: i18n.t('users.modal_edit_title'),
      });
      roleDd = setupDesktopDropdown(modalInst.body.querySelector('[data-ref="dropdown-user-role"]'));
      statusDd = setupDesktopDropdown(modalInst.body.querySelector('[data-ref="dropdown-user-status"]'));
    };

    const openApproveRequestModal = (reqItem) => {
      const roleDdHtml = renderDropdownFieldHtml({
        dataRef: 'dropdown-req-role',
        label: i18n.t('requests.field_initial_role'),
        options: [
          { label: i18n.t('roles.moderator'), value: 'moderator' },
          { label: i18n.t('roles.admin'), value: 'admin' },
          { label: i18n.t('roles.superadmin'), value: 'superadmin' },
        ],
        selectedValue: 'moderator',
      });

      let roleDd = null;
      const modalInst = window.openModal({
        bodyHtml: `<div class="component-form-stack">${roleDdHtml}</div>`,
        cancelText: i18n.t('common.cancel'),
        confirmText: i18n.t('requests.action_approve'),
        description: i18n.t('requests.modal_approve_desc', { username: reqItem.username }),
        onConfirm: async (inst) => {
          const res = await desktopApi('POST', `/api/admin/registration-requests/${encodeURIComponent(reqItem.uuid)}/approve`, {
            role: roleDd ? roleDd.getValue() : 'moderator',
          });
          if (handleSessionExpiredIfNeeded(res)) return true;
          if (!res.ok) {
            inst.showError(resolveApiErrorMessage(res, 'common.error'));
            return false;
          }
          window.toast?.success(i18n.t('requests.approved_success'));
          await loadSubTabData();
          return true;
        },
        size: 'sm',
        title: i18n.t('requests.modal_approve_title'),
      });
      roleDd = setupDesktopDropdown(modalInst.body.querySelector('[data-ref="dropdown-req-role"]'));
    };

    const openRejectRequestModal = (reqItem) => {
      const modalInst = window.openModal({
        bodyHtml: `
          <div class="component-form-stack">
            <label class="component-field component-field--textarea">
              <textarea class="component-field__input component-field__textarea" data-ref="input-reject-note" maxlength="255" placeholder=" "></textarea>
              <span class="component-field__label">${escapeHtml(i18n.t('requests.field_reject_note'))}</span>
            </label>
          </div>
        `,
        cancelText: i18n.t('common.cancel'),
        confirmText: i18n.t('requests.action_reject'),
        description: i18n.t('requests.modal_reject_desc', { username: reqItem.username }),
        isDanger: true,
        onConfirm: async (inst) => {
          const note = (inst.body.querySelector('[data-ref="input-reject-note"]')?.value || '').trim();
          const res = await desktopApi('POST', `/api/admin/registration-requests/${encodeURIComponent(reqItem.uuid)}/reject`, {
            notes: note || null,
          });
          if (handleSessionExpiredIfNeeded(res)) return true;
          if (!res.ok) {
            inst.showError(resolveApiErrorMessage(res, 'common.error'));
            return false;
          }
          window.toast?.success(i18n.t('requests.rejected_success'));
          await loadSubTabData();
          return true;
        },
        size: 'sm',
        title: i18n.t('requests.modal_reject_title'),
      });
      return modalInst;
    };

    const loadSubTabData = async () => {
      syncSubTabButtons();
      if (activeSubTab === 'users') {
        const res = await desktopApi('GET', '/api/admin/users');
        if (handleSessionExpiredIfNeeded(res)) return;
        if (!res.ok) {
          window.toast?.error(resolveApiErrorMessage(res, 'users.error_load'));
          return;
        }
        const items = Array.isArray(res.users) ? res.users : [];
        if (countBadgeEl) countBadgeEl.textContent = String(items.length);
        if (items.length === 0) {
          tableElUsers?.classList.add('is-hidden');
          if (emptyTitleEl) emptyTitleEl.textContent = i18n.t('users.empty_title');
          if (emptyDescEl) emptyDescEl.textContent = i18n.t('users.empty_desc');
          emptyEl?.classList.remove('is-hidden');
          return;
        }
        emptyEl?.classList.add('is-hidden');
        tableElUsers?.classList.remove('is-hidden');
        if (theadEl) {
          theadEl.innerHTML = `
            <tr>
              <th class="component-table__cell--pl20">${escapeHtml(i18n.t('users.col_username'))}</th>
              <th>${escapeHtml(i18n.t('users.col_email'))}</th>
              <th>${escapeHtml(i18n.t('users.col_role'))}</th>
              <th>${escapeHtml(i18n.t('users.col_status'))}</th>
              <th class="component-table__cell--pr20">${escapeHtml(i18n.t('users.col_created'))}</th>
            </tr>
          `;
        }
        if (tbodyEl) {
          tbodyEl.innerHTML = items.map((u) => {
            const stClass = u.status === 'active' ? 'component-badge--success' : 'component-badge--danger';
            return `
              <tr data-user-uuid="${escapeHtml(u.uuid)}">
                <td class="component-table__cell--pl20">
                  <div class="component-table__meta">
                    <span class="component-table__title">${escapeHtml(u.username)}</span>
                    <span class="component-table__sub">${escapeHtml(u.uuid)}</span>
                  </div>
                </td>
                <td><span class="component-badge component-badge--sm">${escapeHtml(u.email)}</span></td>
                <td><span class="component-badge component-badge--sm">${escapeHtml(i18n.t(`roles.${u.role || 'moderator'}`))}</span></td>
                <td><span class="component-badge component-badge--sm ${stClass}">${escapeHtml(i18n.t(`users.status_${u.status || 'active'}`))}</span></td>
                <td class="component-table__cell--pr20"><span class="component-badge component-badge--sm">${escapeHtml(formatDateTimeDisplay(u.created_at))}</span></td>
              </tr>
            `;
          }).join('');
          if (canEditUsers) {
            tbodyEl.querySelectorAll('tr[data-user-uuid]').forEach((row) => {
              row.addEventListener('click', () => {
                const uuid = row.getAttribute('data-user-uuid');
                const found = items.find((item) => item.uuid === uuid);
                if (found) openEditUserModal(found);
              });
            });
          }
        }
      } else {
        const res = await desktopApi('GET', '/api/admin/registration-requests');
        if (handleSessionExpiredIfNeeded(res)) return;
        if (!res.ok) {
          window.toast?.error(resolveApiErrorMessage(res, 'requests.error_load'));
          return;
        }
        const items = Array.isArray(res.requests) ? res.requests : [];
        if (countBadgeEl) countBadgeEl.textContent = String(items.length);
        if (items.length === 0) {
          tableElUsers?.classList.add('is-hidden');
          if (emptyTitleEl) emptyTitleEl.textContent = i18n.t('requests.empty_title');
          if (emptyDescEl) emptyDescEl.textContent = i18n.t('requests.empty_desc');
          emptyEl?.classList.remove('is-hidden');
          return;
        }
        emptyEl?.classList.add('is-hidden');
        tableElUsers?.classList.remove('is-hidden');
        if (theadEl) {
          theadEl.innerHTML = `
            <tr>
              <th class="component-table__cell--pl20">${escapeHtml(i18n.t('requests.col_username'))}</th>
              <th>${escapeHtml(i18n.t('requests.col_email'))}</th>
              <th>${escapeHtml(i18n.t('requests.col_status'))}</th>
              <th>${escapeHtml(i18n.t('requests.col_date'))}</th>
              <th class="component-table__cell--pr20"></th>
            </tr>
          `;
        }
        if (tbodyEl) {
          tbodyEl.innerHTML = items.map((r) => {
            const stClass = r.status === 'approved'
              ? 'component-badge--success'
              : r.status === 'rejected'
                ? 'component-badge--danger'
                : 'component-badge--warning';
            const actionsHtml = r.status === 'pending' && canReviewRequests
              ? `
                <div class="component-group component-group--actions">
                  <button type="button" class="component-button component-button--h34 component-button--black" data-action="approve-req" data-req-uuid="${escapeHtml(r.uuid)}">${escapeHtml(i18n.t('requests.action_approve'))}</button>
                  <button type="button" class="component-button component-button--h34 component-button--danger" data-action="reject-req" data-req-uuid="${escapeHtml(r.uuid)}">${escapeHtml(i18n.t('requests.action_reject'))}</button>
                </div>
              `
              : '';
            return `
              <tr data-req-row="${escapeHtml(r.uuid)}">
                <td class="component-table__cell--pl20">
                  <div class="component-table__meta">
                    <span class="component-table__title">${escapeHtml(r.username)}</span>
                    <span class="component-table__sub">${escapeHtml(r.ip_address || '')}</span>
                  </div>
                </td>
                <td><span class="component-badge component-badge--sm">${escapeHtml(r.email)}</span></td>
                <td><span class="component-badge component-badge--sm ${stClass}">${escapeHtml(i18n.t(`requests.status_${r.status || 'pending'}`))}</span></td>
                <td><span class="component-badge component-badge--sm">${escapeHtml(formatDateTimeDisplay(r.created_at))}</span></td>
                <td class="component-table__cell--pr20">${actionsHtml}</td>
              </tr>
            `;
          }).join('');
          tbodyEl.querySelectorAll('[data-action="approve-req"]').forEach((btn) => {
            btn.addEventListener('click', (e) => {
              e.stopPropagation();
              const uuid = btn.getAttribute('data-req-uuid');
              const found = items.find((item) => item.uuid === uuid);
              if (found) openApproveRequestModal(found);
            });
          });
          tbodyEl.querySelectorAll('[data-action="reject-req"]').forEach((btn) => {
            btn.addEventListener('click', (e) => {
              e.stopPropagation();
              const uuid = btn.getAttribute('data-req-uuid');
              const found = items.find((item) => item.uuid === uuid);
              if (found) openRejectRequestModal(found);
            });
          });
        }
      }
    };

    btnSubUsers?.addEventListener('click', () => {
      activeSubTab = 'users';
      void loadSubTabData();
    });
    btnSubRequests?.addEventListener('click', () => {
      activeSubTab = 'requests';
      void loadSubTabData();
    });
    btnRefreshUsers?.addEventListener('click', () => void loadSubTabData());

    await loadSubTabData();
  };

  const showPermissionsTab = async () => {
    if (!mainWrapper) return;
    removeDynamicSubBlocks();
    rafflesBlock?.classList.add('is-hidden');
    setActiveNavSection('permissions');
    setAvatarMenuOpen(false);
    if (window.innerWidth <= 768) setDrawerOpen(false);

    const canManagePerms = hasPerm('permissions.manage');
    let selectedRole = 'moderator';
    let allPerms = [];
    let roleMap = { admin: [], moderator: [], superadmin: [] };
    let draftSet = new Set();

    const block = document.createElement('div');
    block.className = 'component-block component-block--flush';
    block.setAttribute('data-ref', 'permissions-block');
    block.innerHTML = `
      <div class="component-block__header">
        <div class="component-title-badge">
          <h1 class="component-title-badge__text">${escapeHtml(i18n.t('perms.title'))}</h1>
          <span class="component-badge component-badge--sm" data-ref="perms-count-badge">0</span>
        </div>
        <div class="component-block__actions">
          <div class="component-group component-group--actions" data-ref="perms-role-tabs">
            <button type="button" class="component-button component-button--h36 component-button--secondary" data-role-tab="superadmin">${escapeHtml(i18n.t('roles.superadmin'))}</button>
            <button type="button" class="component-button component-button--h36 component-button--secondary" data-role-tab="admin">${escapeHtml(i18n.t('roles.admin'))}</button>
            <button type="button" class="component-button component-button--h36 component-button--black" data-role-tab="moderator">${escapeHtml(i18n.t('roles.moderator'))}</button>
            <button type="button" class="component-button component-button--h36 component-button--black${canManagePerms ? '' : ' is-hidden'}" data-ref="btn-save-perms">
              <span>${escapeHtml(i18n.t('common.save'))}</span>
            </button>
          </div>
        </div>
      </div>
      <div class="component-block__scrollable">
        <div class="component-perm-container" data-ref="perms-matrix-body"></div>
      </div>
    `;
    mainWrapper.appendChild(block);

    const matrixBody = block.querySelector('[data-ref="perms-matrix-body"]');
    const countBadgeEl = block.querySelector('[data-ref="perms-count-badge"]');
    const btnSavePerms = block.querySelector('[data-ref="btn-save-perms"]');
    const roleButtons = block.querySelectorAll('[data-role-tab]');

    const renderMatrix = () => {
      roleButtons.forEach((btn) => {
        const isCurrent = btn.getAttribute('data-role-tab') === selectedRole;
        btn.classList.toggle('component-button--black', isCurrent);
        btn.classList.toggle('component-button--secondary', !isCurrent);
      });
      if (countBadgeEl) countBadgeEl.textContent = String(draftSet.size);
      if (!matrixBody) return;

      const grouped = new Map();
      allPerms.forEach((p) => {
        if (!grouped.has(p.module)) grouped.set(p.module, []);
        grouped.get(p.module).push(p);
      });

      const hintHtml = selectedRole === 'superadmin'
        ? `<div class="component-badge component-badge--sm">${escapeHtml(i18n.t('perms.superadmin_lock_hint'))}</div>`
        : '';

      matrixBody.innerHTML = hintHtml + Array.from(grouped.entries()).map(([mod, list]) => {
        const modLabel = i18n.t(`perms.module_${mod}`);
        const rowsHtml = list.map((perm) => {
          const checked = draftSet.has(perm.code);
          const isLocked = selectedRole === 'superadmin' && (perm.code === 'permissions.read' || perm.code === 'permissions.manage' || perm.code === 'users.read' || perm.code === 'users.manage');
          const disabled = !canManagePerms || isLocked;
          return `
            <div class="component-perm-row">
              <div class="component-perm-row__info">
                <span class="component-perm-row__code">${escapeHtml(perm.code)}</span>
                <span class="component-perm-row__desc">${escapeHtml(perm.description)}</span>
              </div>
              <label class="component-switch">
                <input type="checkbox" class="component-switch__input" data-perm-code="${escapeHtml(perm.code)}" ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''} />
                <span class="component-switch__track"><span class="component-switch__thumb"></span></span>
              </label>
            </div>
          `;
        }).join('');
        return `
          <div class="component-perm-group">
            <div class="component-perm-group__header">
              <span class="component-perm-group__title">${escapeHtml(modLabel)}</span>
              <span class="component-badge component-badge--sm">${list.length}</span>
            </div>
            <div class="component-perm-list">${rowsHtml}</div>
          </div>
        `;
      }).join('');

      matrixBody.querySelectorAll('input[data-perm-code]').forEach((input) => {
        input.addEventListener('change', () => {
          const code = input.getAttribute('data-perm-code');
          if (!code) return;
          if (input.checked) draftSet.add(code);
          else draftSet.delete(code);
          if (countBadgeEl) countBadgeEl.textContent = String(draftSet.size);
        });
      });
    };

    const loadPermissions = async () => {
      const res = await desktopApi('GET', '/api/admin/permissions');
      if (handleSessionExpiredIfNeeded(res)) return;
      if (!res.ok) {
        window.toast?.error(resolveApiErrorMessage(res, 'perms.error_load'));
        return;
      }
      allPerms = Array.isArray(res.permissions) ? res.permissions : [];
      roleMap = res.roles || { admin: [], moderator: [], superadmin: [] };
      draftSet = new Set(Array.isArray(roleMap[selectedRole]) ? roleMap[selectedRole] : []);
      renderMatrix();
    };

    roleButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedRole = btn.getAttribute('data-role-tab') || 'moderator';
        draftSet = new Set(Array.isArray(roleMap[selectedRole]) ? roleMap[selectedRole] : []);
        renderMatrix();
      });
    });

    btnSavePerms?.addEventListener('click', async () => {
      btnSavePerms.disabled = true;
      try {
        const res = await desktopApi('PUT', `/api/admin/roles/${encodeURIComponent(selectedRole)}/permissions`, {
          permissions: Array.from(draftSet),
        });
        if (handleSessionExpiredIfNeeded(res)) return;
        if (!res.ok) {
          window.toast?.error(resolveApiErrorMessage(res, 'perms.error_save'));
          return;
        }
        roleMap[selectedRole] = Array.isArray(res.permissions) ? res.permissions : Array.from(draftSet);
        draftSet = new Set(roleMap[selectedRole]);
        if (activeSessionUser && activeSessionUser.role === selectedRole) {
          activeUserPermissions = new Set(roleMap[selectedRole]);
        }
        window.toast?.success(i18n.t('perms.saved_success'));
        renderMatrix();
      } finally {
        btnSavePerms.disabled = false;
      }
    });

    await loadPermissions();
  };

  const showAuditTab = async () => {
    if (!mainWrapper) return;
    removeDynamicSubBlocks();
    rafflesBlock?.classList.add('is-hidden');
    setActiveNavSection('audit');
    setAvatarMenuOpen(false);
    if (window.innerWidth <= 768) setDrawerOpen(false);

    let sourceFilter = '';
    let auditSearch = '';
    let auditPage = 1;
    let auditSearchTimer = null;

    const block = document.createElement('div');
    block.className = 'component-block component-block--flush';
    block.setAttribute('data-ref', 'audit-block');
    block.innerHTML = `
      <div class="component-block__header">
        <div class="component-title-badge">
          <h1 class="component-title-badge__text">${escapeHtml(i18n.t('audit.title'))}</h1>
          <span class="component-badge component-badge--sm" data-ref="audit-count-badge">0</span>
        </div>
        <div class="component-block__actions">
          <div class="component-group component-group--actions">
            <button type="button" class="component-button component-button--h34 component-button--black" data-audit-source="">${escapeHtml(i18n.t('audit.filter_all'))}</button>
            <button type="button" class="component-button component-button--h34 component-button--secondary" data-audit-source="web">${escapeHtml(i18n.t('audit.filter_web'))}</button>
            <button type="button" class="component-button component-button--h34 component-button--secondary" data-audit-source="desktop">${escapeHtml(i18n.t('audit.filter_desktop'))}</button>
            <button type="button" class="component-button component-button--h34 component-button--secondary" data-audit-source="system">${escapeHtml(i18n.t('audit.filter_system'))}</button>
            <button type="button" class="component-button component-button--h36 component-button--icon-only" data-ref="btn-toggle-audit-search" aria-label="${escapeHtml(i18n.t('common.search'))}" title="${escapeHtml(i18n.t('common.search'))}">${ICON_SEARCH}</button>
            <button type="button" class="component-button component-button--h36 component-button--icon-only" data-ref="btn-refresh-audit" aria-label="${escapeHtml(i18n.t('common.refresh'))}" title="${escapeHtml(i18n.t('common.refresh'))}">${ICON_REFRESH}</button>
          </div>
        </div>
      </div>

      <div class="component-floating-search is-hidden" data-ref="audit-search-toolbar">
        <div class="component-floating-search__inner">
          <div class="component-search component-search--floating">
            <div class="component-search__icon">${ICON_SEARCH}</div>
            <div class="component-search__input-box">
              <input class="component-search__input" data-ref="audit-search-input" type="text" maxlength="100" autocomplete="off" placeholder="${escapeHtml(i18n.t('audit.search_placeholder'))}" />
            </div>
            <button type="button" class="component-button component-button--h34 component-button--icon-only is-hidden" data-ref="btn-clear-audit-search" aria-label="${escapeHtml(i18n.t('common.clear_search'))}">${ICON_CLOSE}</button>
          </div>
        </div>
      </div>

      <div class="component-block__scrollable">
        <div class="component-table-wrapper component-table-wrapper--flush">
          <table class="component-table component-table--flush" data-ref="audit-table">
            <thead>
              <tr>
                <th class="component-table__cell--pl20">${escapeHtml(i18n.t('audit.col_date'))}</th>
                <th>${escapeHtml(i18n.t('audit.col_source'))}</th>
                <th>${escapeHtml(i18n.t('audit.col_actor'))}</th>
                <th>${escapeHtml(i18n.t('audit.col_action'))}</th>
                <th>${escapeHtml(i18n.t('audit.col_entity'))}</th>
                <th class="component-table__cell--pr20">${escapeHtml(i18n.t('audit.col_ip'))}</th>
              </tr>
            </thead>
            <tbody data-ref="audit-tbody"></tbody>
          </table>
          <div class="component-empty-state is-hidden" data-ref="audit-empty-state">
            <div class="component-empty-state__icon">${ICON_HISTORY}</div>
            <h2 class="component-empty-state__title">${escapeHtml(i18n.t('audit.empty_title'))}</h2>
            <p class="component-empty-state__desc">${escapeHtml(i18n.t('audit.empty_desc'))}</p>
          </div>
        </div>
      </div>

      <div class="component-pagination is-hidden" data-ref="audit-pagination">
        <button type="button" class="component-button component-button--h34 component-button--secondary" data-ref="btn-audit-prev">${escapeHtml(i18n.t('common.prev'))}</button>
        <span class="component-badge component-badge--sm" data-ref="audit-page-label"></span>
        <button type="button" class="component-button component-button--h34 component-button--secondary" data-ref="btn-audit-next">${escapeHtml(i18n.t('common.next'))}</button>
      </div>
    `;
    mainWrapper.appendChild(block);

    const countBadgeEl = block.querySelector('[data-ref="audit-count-badge"]');
    const searchToolbarEl = block.querySelector('[data-ref="audit-search-toolbar"]');
    const searchInputEl = block.querySelector('[data-ref="audit-search-input"]');
    const btnClearSearchEl = block.querySelector('[data-ref="btn-clear-audit-search"]');
    const btnToggleSearchEl = block.querySelector('[data-ref="btn-toggle-audit-search"]');
    const btnRefreshEl = block.querySelector('[data-ref="btn-refresh-audit"]');
    const tableElAudit = block.querySelector('[data-ref="audit-table"]');
    const tbodyEl = block.querySelector('[data-ref="audit-tbody"]');
    const emptyEl = block.querySelector('[data-ref="audit-empty-state"]');
    const paginationEl = block.querySelector('[data-ref="audit-pagination"]');
    const btnPrevEl = block.querySelector('[data-ref="btn-audit-prev"]');
    const btnNextEl = block.querySelector('[data-ref="btn-audit-next"]');
    const pageLabelEl = block.querySelector('[data-ref="audit-page-label"]');
    const sourceButtons = block.querySelectorAll('[data-audit-source]');

    const loadAuditLogs = async () => {
      sourceButtons.forEach((btn) => {
        const isCurrent = (btn.getAttribute('data-audit-source') || '') === sourceFilter;
        btn.classList.toggle('component-button--black', isCurrent);
        btn.classList.toggle('component-button--secondary', !isCurrent);
      });
      const qs = new URLSearchParams();
      qs.set('page', String(auditPage));
      qs.set('limit', '50');
      if (sourceFilter) qs.set('source', sourceFilter);
      if (auditSearch) qs.set('search', auditSearch);

      const res = await desktopApi('GET', `/api/admin/audit-logs?${qs.toString()}`);
      if (handleSessionExpiredIfNeeded(res)) return;
      if (!res.ok) {
        window.toast?.error(resolveApiErrorMessage(res, 'audit.error_load'));
        return;
      }

      const items = Array.isArray(res.logs) ? res.logs : [];
      const pagination = res.pagination || { page: 1, total: items.length, total_pages: 1 };
      if (countBadgeEl) countBadgeEl.textContent = String(pagination.total || 0);

      if (items.length === 0) {
        tableElAudit?.classList.add('is-hidden');
        emptyEl?.classList.remove('is-hidden');
        paginationEl?.classList.add('is-hidden');
        return;
      }

      emptyEl?.classList.add('is-hidden');
      tableElAudit?.classList.remove('is-hidden');
      if (tbodyEl) {
        tbodyEl.innerHTML = items.map((entry) => {
          const srcClass = entry.source === 'web'
            ? 'component-badge--info'
            : entry.source === 'desktop'
              ? 'component-badge--success'
              : 'component-badge--warning';
          const entityText = entry.entity_id ? `${entry.entity_type}: ${entry.entity_id}` : entry.entity_type;
          return `
            <tr data-audit-uuid="${escapeHtml(entry.uuid)}">
              <td class="component-table__cell--pl20"><span class="component-badge component-badge--sm">${escapeHtml(formatDateTimeDisplay(entry.created_at))}</span></td>
              <td><span class="component-badge component-badge--sm ${srcClass}">${escapeHtml(i18n.t(`audit.source_${entry.source || 'system'}`))}</span></td>
              <td><span class="component-badge component-badge--sm">${escapeHtml(entry.actor_label || entry.actor_type)}</span></td>
              <td><span class="component-badge component-badge--sm">${escapeHtml(entry.action)}</span></td>
              <td><span class="component-badge component-badge--sm">${escapeHtml(entityText)}</span></td>
              <td class="component-table__cell--pr20"><span class="component-badge component-badge--sm">${escapeHtml(entry.ip_address || '-')}</span></td>
            </tr>
          `;
        }).join('');

        tbodyEl.querySelectorAll('tr[data-audit-uuid]').forEach((row) => {
          row.addEventListener('click', () => {
            const uuid = row.getAttribute('data-audit-uuid');
            const entry = items.find((item) => item.uuid === uuid);
            if (!entry) return;
            const formattedJson = JSON.stringify(entry, null, 2);
            window.openModal({
              bodyHtml: `<pre class="component-code-pre">${escapeHtml(formattedJson)}</pre>`,
              cancelText: i18n.t('common.close'),
              description: i18n.t('audit.modal_detail_desc'),
              showCancel: true,
              showConfirm: false,
              size: 'md',
              title: i18n.t('audit.modal_detail_title'),
            });
          });
        });
      }

      if (paginationEl) {
        paginationEl.classList.toggle('is-hidden', pagination.total_pages <= 1);
      }
      if (pageLabelEl) {
        pageLabelEl.textContent = i18n.t('audit.page_info', { page: pagination.page, total: pagination.total_pages });
      }
      if (btnPrevEl) btnPrevEl.disabled = pagination.page <= 1;
      if (btnNextEl) btnNextEl.disabled = pagination.page >= pagination.total_pages;
    };

    sourceButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        sourceFilter = btn.getAttribute('data-audit-source') || '';
        auditPage = 1;
        void loadAuditLogs();
      });
    });

    btnToggleSearchEl?.addEventListener('click', () => {
      const hidden = searchToolbarEl?.classList.toggle('is-hidden');
      if (!hidden) searchInputEl?.focus();
    });

    searchInputEl?.addEventListener('input', () => {
      auditSearch = (searchInputEl.value || '').trim();
      btnClearSearchEl?.classList.toggle('is-hidden', !auditSearch);
      auditPage = 1;
      if (auditSearchTimer) clearTimeout(auditSearchTimer);
      auditSearchTimer = setTimeout(() => void loadAuditLogs(), 220);
    });

    btnClearSearchEl?.addEventListener('click', () => {
      if (searchInputEl) searchInputEl.value = '';
      auditSearch = '';
      btnClearSearchEl.classList.add('is-hidden');
      auditPage = 1;
      void loadAuditLogs();
    });

    btnRefreshEl?.addEventListener('click', () => void loadAuditLogs());
    btnPrevEl?.addEventListener('click', () => {
      if (auditPage > 1) {
        auditPage -= 1;
        void loadAuditLogs();
      }
    });
    btnNextEl?.addEventListener('click', () => {
      auditPage += 1;
      void loadAuditLogs();
    });

    await loadAuditLogs();
  };

  railItemRaffles?.addEventListener('click', showRafflesTab);
  drawerNavRaffles?.addEventListener('click', showRafflesTab);
  btnMenuRaffles?.addEventListener('click', showRafflesTab);

  railItemBanks?.addEventListener('click', () => void showBankAccountsTab());
  drawerNavBanks?.addEventListener('click', () => void showBankAccountsTab());
  btnMenuBanks?.addEventListener('click', () => void showBankAccountsTab());

  railItemUsers?.addEventListener('click', () => void showUsersTab());
  drawerNavUsers?.addEventListener('click', () => void showUsersTab());
  btnMenuUsers?.addEventListener('click', () => void showUsersTab());

  railItemPermissions?.addEventListener('click', () => void showPermissionsTab());
  drawerNavPermissions?.addEventListener('click', () => void showPermissionsTab());
  btnMenuPermissions?.addEventListener('click', () => void showPermissionsTab());

  const formatBytes = (bytes) => {
    const val = Number(bytes || 0);
    if (val < 1024) return `${val} B`;
    if (val < 1024 * 1024) return `${(val / 1024).toFixed(1)} KB`;
    return `${(val / (1024 * 1024)).toFixed(2)} MB`;
  };

  const showBackupsTab = async () => {
    if (!mainWrapper) return;
    removeDynamicSubBlocks();
    rafflesBlock?.classList.add('is-hidden');
    setActiveNavSection('backups');
    setAvatarMenuOpen(false);
    if (window.innerWidth <= 768) setDrawerOpen(false);

    const canManageBackups = hasPerm('backups.manage');
    let currentSettings = { auto_enabled: false, interval_hours: 24, last_run_at: null, next_run_at: null, retention_count: 14 };
    let isCreatingBackup = false;

    const block = document.createElement('div');
    block.className = 'component-block component-block--flush';
    block.setAttribute('data-ref', 'backups-block');
    block.innerHTML = `
      <div class="component-block__header">
        <div class="component-title-badge">
          <h1 class="component-title-badge__text">${escapeHtml(i18n.t('backups.title'))}</h1>
          <span class="component-badge component-badge--sm" data-ref="backups-count-badge">0</span>
        </div>
        <div class="component-block__actions">
          <div class="component-group component-group--actions">
            <button type="button" class="component-button component-button--h36 component-button--icon-only" data-ref="btn-refresh-backups" aria-label="${escapeHtml(i18n.t('common.refresh'))}" title="${escapeHtml(i18n.t('common.refresh'))}">
              ${ICON_REFRESH}
            </button>
            <button type="button" class="component-button component-button--h36 component-button--secondary component-button--icon-only${canManageBackups ? '' : ' is-hidden'}" data-ref="btn-config-backups" aria-label="${escapeHtml(i18n.t('backups.action_schedule'))}" title="${escapeHtml(i18n.t('backups.action_schedule'))}">
              ${ICON_SCHEDULE}
            </button>
            <button type="button" class="component-button component-button--h36 component-button--black component-button--icon-only${canManageBackups ? '' : ' is-hidden'}" data-ref="btn-create-backup" aria-label="${escapeHtml(i18n.t('backups.action_create'))}" title="${escapeHtml(i18n.t('backups.action_create'))}">
              ${ICON_BACKUP}
            </button>
          </div>
        </div>
      </div>

      <div class="component-subbar" data-ref="backups-schedule-bar">
        <span class="component-badge component-badge--sm" data-ref="backups-schedule-pill"></span>
        <span class="component-subbar__text" data-ref="backups-schedule-summary"></span>
      </div>

      <div class="component-block__scrollable">
        <div class="component-table-wrapper component-table-wrapper--flush">
          <table class="component-table component-table--flush" data-ref="backups-table">
            <thead>
              <tr>
                <th class="component-table__cell--pl20">${escapeHtml(i18n.t('backups.col_file'))}</th>
                <th>${escapeHtml(i18n.t('backups.col_trigger'))}</th>
                <th>${escapeHtml(i18n.t('backups.col_status'))}</th>
                <th>${escapeHtml(i18n.t('backups.col_size'))}</th>
                <th>${escapeHtml(i18n.t('backups.col_date'))}</th>
                <th class="component-table__cell--pr20">${escapeHtml(i18n.t('backups.col_actions'))}</th>
              </tr>
            </thead>
            <tbody data-ref="backups-tbody"></tbody>
          </table>
          <div class="component-empty-state is-hidden" data-ref="backups-empty-state">
            <div class="component-empty-state__icon">${ICON_BACKUP}</div>
            <h2 class="component-empty-state__title">${escapeHtml(i18n.t('backups.empty_title'))}</h2>
            <p class="component-empty-state__desc">${escapeHtml(i18n.t('backups.empty_desc'))}</p>
          </div>
        </div>
      </div>
    `;
    mainWrapper.appendChild(block);

    const countBadgeEl = block.querySelector('[data-ref="backups-count-badge"]');
    const schedulePillEl = block.querySelector('[data-ref="backups-schedule-pill"]');
    const scheduleSummaryEl = block.querySelector('[data-ref="backups-schedule-summary"]');
    const btnRefreshEl = block.querySelector('[data-ref="btn-refresh-backups"]');
    const btnConfigEl = block.querySelector('[data-ref="btn-config-backups"]');
    const btnCreateEl = block.querySelector('[data-ref="btn-create-backup"]');
    const btnCreateLabelEl = block.querySelector('[data-ref="btn-create-backup-label"]');
    const tableElBackups = block.querySelector('[data-ref="backups-table"]');
    const tbodyEl = block.querySelector('[data-ref="backups-tbody"]');
    const emptyEl = block.querySelector('[data-ref="backups-empty-state"]');

    const renderScheduleSummary = () => {
      const enabled = Boolean(currentSettings.auto_enabled);
      if (schedulePillEl) {
        schedulePillEl.textContent = enabled ? i18n.t('backups.trigger_auto') : i18n.t('backups.trigger_manual');
        schedulePillEl.classList.toggle('component-badge--success', enabled);
      }
      if (scheduleSummaryEl) {
        const intervalText = i18n.t(`backups.interval_${currentSettings.interval_hours || 24}`);
        scheduleSummaryEl.textContent = enabled
          ? i18n.t('backups.auto_on_summary', {
              interval: intervalText,
              next: currentSettings.next_run_at ? formatDateTimeDisplay(currentSettings.next_run_at) : '-',
              retention: currentSettings.retention_count || 14,
            })
          : i18n.t('backups.auto_off_summary', {
              retention: currentSettings.retention_count || 14,
            });
      }
    };

    const openScheduleModal = () => {
      const intervalDdHtml = renderDropdownFieldHtml({
        dataRef: 'dropdown-backup-interval',
        label: i18n.t('backups.field_interval'),
        options: [
          { label: i18n.t('backups.interval_1'), value: '1' },
          { label: i18n.t('backups.interval_6'), value: '6' },
          { label: i18n.t('backups.interval_12'), value: '12' },
          { label: i18n.t('backups.interval_24'), value: '24' },
          { label: i18n.t('backups.interval_72'), value: '72' },
          { label: i18n.t('backups.interval_168'), value: '168' },
        ],
        selectedValue: String(currentSettings.interval_hours || 24),
      });

      let intervalDd = null;
      const modalInst = window.openModal({
        bodyHtml: `
          <div class="component-form-stack">
            <div class="component-switch-row">
              <span class="component-switch-row__label">${escapeHtml(i18n.t('backups.field_auto_enabled'))}</span>
              <label class="component-switch">
                <input type="checkbox" class="component-switch__input" data-ref="input-backup-auto-enabled" ${currentSettings.auto_enabled ? 'checked' : ''} />
                <span class="component-switch__track"><span class="component-switch__thumb"></span></span>
              </label>
            </div>
            ${intervalDdHtml}
            <label class="component-field">
              <input type="number" min="1" max="100" step="1" class="component-field__input" data-ref="input-backup-retention" placeholder=" " value="${escapeHtml(String(currentSettings.retention_count || 14))}" />
              <span class="component-field__label">${escapeHtml(i18n.t('backups.field_retention'))}</span>
            </label>
          </div>
        `,
        cancelText: i18n.t('common.cancel'),
        confirmClass: 'component-button--black',
        confirmText: i18n.t('common.save'),
        description: i18n.t('backups.modal_schedule_desc'),
        onClose: () => {
          intervalDd?.destroy();
        },
        onConfirm: async (inst) => {
          const autoEnabled = Boolean(inst.body.querySelector('[data-ref="input-backup-auto-enabled"]')?.checked);
          const intervalHours = Number(intervalDd ? intervalDd.getValue() : currentSettings.interval_hours || 24);
          const retentionCount = Number(inst.body.querySelector('[data-ref="input-backup-retention"]')?.value);

          const res = await desktopApi('PUT', '/api/admin/backups/settings', {
            auto_enabled: autoEnabled,
            interval_hours: intervalHours,
            retention_count: retentionCount,
          });
          if (handleSessionExpiredIfNeeded(res)) return true;
          if (!res.ok || !res.settings) {
            inst.showError(resolveApiErrorMessage(res, 'backups.error_save_settings'));
            return false;
          }
          currentSettings = res.settings;
          renderScheduleSummary();
          window.toast?.success(i18n.t('backups.settings_saved'));
          return true;
        },
        size: 'sm',
        title: i18n.t('backups.modal_schedule_title'),
      });
      intervalDd = setupDesktopDropdown(modalInst.body.querySelector('[data-ref="dropdown-backup-interval"]'));
    };

    const triggerDownloadBackup = async (item) => {
      const res = await desktopApi('GET', `/api/admin/backups/${encodeURIComponent(item.uuid)}/download`);
      if (handleSessionExpiredIfNeeded(res)) return;
      if (!res.ok || !res.data_base64) {
        window.toast?.error(resolveApiErrorMessage(res, 'backups.error_download'));
        return;
      }
      const binary = atob(res.data_base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: res.content_type || 'application/gzip' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.file_name || item.file_name || 'backup.sql.gz';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      window.toast?.success(i18n.t('backups.downloaded_success'));
    };

    const loadBackups = async () => {
      const res = await desktopApi('GET', '/api/admin/backups');
      if (handleSessionExpiredIfNeeded(res)) return;
      if (!res.ok) {
        window.toast?.error(resolveApiErrorMessage(res, 'backups.error_load'));
        return;
      }
      if (res.settings) {
        currentSettings = res.settings;
      }
      renderScheduleSummary();

      const items = Array.isArray(res.backups) ? res.backups : [];
      if (countBadgeEl) countBadgeEl.textContent = String(items.length);

      if (items.length === 0) {
        tableElBackups?.classList.add('is-hidden');
        emptyEl?.classList.remove('is-hidden');
        return;
      }

      emptyEl?.classList.add('is-hidden');
      tableElBackups?.classList.remove('is-hidden');

      if (tbodyEl) {
        tbodyEl.innerHTML = items.map((item) => {
          const isOk = item.status === 'completed';
          const statusClass = isOk ? 'component-badge--success' : 'component-badge--danger';
          const triggerClass = item.trigger_type === 'auto' ? 'component-badge--info' : '';
          const metaSub = isOk
            ? i18n.t('backups.meta_tables_rows', { rows: item.rows_count || 0, tables: item.tables_count || 0 })
            : (item.error_message || '');
          const actionsHtml = canManageBackups
            ? `
              <div class="component-group component-group--actions">
                ${isOk ? `<button type="button" class="component-button component-button--h34 component-button--secondary" data-action="download-backup" data-backup-uuid="${escapeHtml(item.uuid)}">${escapeHtml(i18n.t('backups.action_download'))}</button>` : ''}
                <button type="button" class="component-button component-button--h34 component-button--danger component-button--icon-only" data-action="delete-backup" data-backup-uuid="${escapeHtml(item.uuid)}" aria-label="${escapeHtml(i18n.t('common.delete'))}" title="${escapeHtml(i18n.t('common.delete'))}">${ICON_DELETE}</button>
              </div>
            `
            : '';

          return `
            <tr data-backup-row="${escapeHtml(item.uuid)}">
              <td class="component-table__cell--pl20">
                <div class="component-table__meta">
                  <span class="component-table__title">${escapeHtml(item.file_name)}</span>
                  <span class="component-table__sub">${escapeHtml(item.s3_key || item.created_by_email || '-')}</span>
                </div>
              </td>
              <td><span class="component-badge component-badge--sm ${triggerClass}">${escapeHtml(i18n.t(`backups.trigger_${item.trigger_type || 'manual'}`))}</span></td>
              <td><span class="component-badge component-badge--sm ${statusClass}">${escapeHtml(i18n.t(`backups.status_${item.status || 'completed'}`))}</span></td>
              <td>
                <div class="component-table__meta">
                  <span class="component-badge component-badge--sm">${escapeHtml(formatBytes(item.size_bytes))}</span>
                  <span class="component-table__sub">${escapeHtml(metaSub)}</span>
                </div>
              </td>
              <td><span class="component-badge component-badge--sm">${escapeHtml(formatDateTimeDisplay(item.created_at))}</span></td>
              <td class="component-table__cell--pr20">${actionsHtml}</td>
            </tr>
          `;
        }).join('');

        tbodyEl.querySelectorAll('[data-action="download-backup"]').forEach((btn) => {
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const uuid = btn.getAttribute('data-backup-uuid');
            const found = items.find((item) => item.uuid === uuid);
            if (found) void triggerDownloadBackup(found);
          });
        });

        tbodyEl.querySelectorAll('[data-action="delete-backup"]').forEach((btn) => {
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const uuid = btn.getAttribute('data-backup-uuid');
            const found = items.find((item) => item.uuid === uuid);
            if (!found) return;
            window.openDeleteConfirmModal({
              description: i18n.t('backups.delete_confirm_desc', { file: found.file_name }),
              onConfirm: async (inst) => {
                const delRes = await desktopApi('DELETE', `/api/admin/backups/${encodeURIComponent(found.uuid)}`);
                if (handleSessionExpiredIfNeeded(delRes)) return true;
                if (!delRes.ok) {
                  inst.showError(resolveApiErrorMessage(delRes, 'backups.error_delete'));
                  return false;
                }
                window.toast?.success(i18n.t('backups.deleted_success'));
                await loadBackups();
                return true;
              },
              title: i18n.t('backups.delete_confirm_title'),
            });
          });
        });
      }
    };

    btnRefreshEl?.addEventListener('click', () => void loadBackups());
    btnConfigEl?.addEventListener('click', openScheduleModal);
    btnCreateEl?.addEventListener('click', async () => {
      if (isCreatingBackup) return;
      isCreatingBackup = true;
      btnCreateEl.disabled = true;
      if (btnCreateLabelEl) btnCreateLabelEl.textContent = i18n.t('backups.action_creating');
      try {
        const res = await desktopApi('POST', '/api/admin/backups', {});
        if (handleSessionExpiredIfNeeded(res)) return;
        if (!res.ok || !res.backup) {
          window.toast?.error(resolveApiErrorMessage(res, 'backups.error_create'));
          return;
        }
        window.toast?.success(i18n.t('backups.created_success', { size: formatBytes(res.backup.size_bytes) }));
        await loadBackups();
      } finally {
        isCreatingBackup = false;
        btnCreateEl.disabled = false;
        if (btnCreateLabelEl) btnCreateLabelEl.textContent = i18n.t('backups.action_create');
      }
    });

    await loadBackups();
  };

  railItemAudit?.addEventListener('click', () => void showAuditTab());
  drawerNavAudit?.addEventListener('click', () => void showAuditTab());
  btnMenuAudit?.addEventListener('click', () => void showAuditTab());

  railItemBackups?.addEventListener('click', () => void showBackupsTab());
  drawerNavBackups?.addEventListener('click', () => void showBackupsTab());
  btnMenuBackups?.addEventListener('click', () => void showBackupsTab());

  drawerActionNewRaffle?.addEventListener('click', () => {
    if (window.innerWidth <= 768) setDrawerOpen(false);
    showRafflesTab();
    void openRaffleModal(null);
  });

  drawerActionNewBank?.addEventListener('click', async () => {
    if (window.innerWidth <= 768) setDrawerOpen(false);
    await showBankAccountsTab();
    openBankAccountModal(null, () => void showBankAccountsTab());
  });

  btnViewPayments?.addEventListener('click', () => {
    const selected = getSelectedRaffle();
    if (selected) void showRafflePaymentsView(selected);
  });

  btnDrawWinner?.addEventListener('click', () => {
    const selected = getSelectedRaffle();
    if (selected) openDrawWinnerModal(selected);
  });

  btnDelete?.addEventListener('click', () => {
    const selected = getSelectedRaffle();
    if (!selected) return;
    window.openDeleteConfirmModal({
      description: i18n.t('raffles.delete_confirm_desc', { name: selected.name }),
      onConfirm: async (inst) => {
        const res = await desktopApi('DELETE', `/api/raffles/${encodeURIComponent(selected.uuid)}`);
        if (handleSessionExpiredIfNeeded(res)) return true;
        if (!res.ok) {
          inst.showError(resolveApiErrorMessage(res, 'common.error'));
          return false;
        }
        selectedUuid = null;
        window.toast?.success(i18n.t('raffles.deleted_success'));
        await loadRaffles();
        return true;
      },
      title: i18n.t('raffles.delete_confirm_title'),
    });
  });

  btnClearSelection?.addEventListener('click', () => {
    selectedUuid = null;
    syncSelectionUi();
  });

  const performLogout = async () => {
    setAvatarMenuOpen(false);
    setDrawerOpen(false);
    cleanupWorkspaceListeners();
    await desktopApi('POST', '/api/auth/logout');
    await desktopSessionClear();
    activeSessionUser = null;
    activeAuthToken = '';
    activeUserPermissions = new Set();
    window.closeAllModals?.();
    window.toast?.info(i18n.t('app.logout_success'));
    renderAuthView('login');
  };

  btnLogout?.addEventListener('click', () => void performLogout());
  btnDrawerLogout?.addEventListener('click', () => void performLogout());

  await loadRaffles();
}

async function bootstrapDesktopApp() {
  const appRoot = document.querySelector('[data-ref="app-root"]');
  if (appRoot) {
    appRoot.innerHTML = `
      <div class="component-session-boot" data-ref="session-boot">
        <span class="component-spinner component-spinner--dark" aria-hidden="true"></span>
      </div>
    `;
  }

  try {
    const stored = await desktopSessionLoad();
    if (stored && stored.ok && stored.token) {
      activeAuthToken = stored.token;
      const meRes = await desktopApi('GET', '/api/auth/me');
      if (meRes && meRes.ok && meRes.user) {
        activeSessionUser = meRes.user;
        activeUserPermissions = new Set(Array.isArray(meRes.permissions) ? meRes.permissions : []);
        await desktopSessionSave(activeAuthToken, meRes.expires_in_seconds || DEFAULT_SESSION_TTL_SECONDS);
        void renderRafflesWorkspace();
        return;
      }
      if (meRes && (meRes.code === 'SESSION_EXPIRED' || meRes.code === 'UNAUTHORIZED' || meRes.code === 'ACCOUNT_INACTIVE')) {
        await desktopSessionClear();
      }
      activeAuthToken = '';
      activeSessionUser = null;
    }
  } catch {
    activeAuthToken = '';
    activeSessionUser = null;
  }

  renderAuthView('login');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => void bootstrapDesktopApp());
} else {
  void bootstrapDesktopApp();
}
