let products = [];
let cart = JSON.parse(localStorage.getItem('MASHILY_CART')) || [];
let currentCategory = 'الكل';
let currentSort = 'default';
let currentProductSearch = '';
let appliedCoupon = null;
let selectedPaymentMethod = 'cash';
let storeInitializationPromise = null;
let storeToastTimer = null;
let storeTickerTimer = null;
let storeEntrancePending = true;
let storeHeadingRevealTimer = null;
let offersLayoutRevision = 0;
let offersCampaignEndTime = NaN;
let offersCampaignExpired = false;
const productElectricTimers = new WeakMap();
const DEFAULT_STORE_URL = 'https://mashily.github.io/mashily-store/';
const DEFAULT_DRIVE_IMAGE_FOLDER_ID = '1ONsyQHZaoPNvzCXWxLjIaXs6yfMwiVRD';
const DRIVE_IMAGE_CACHE_KEY = 'MASHILY_DRIVE_IMAGE_INDEX';
let driveImageIdsByName = new Map();
let driveImageCacheFolderId = '';
let driveImageIndexPromise = null;

function animateStoreModeSwitch(event, button) {
    if (!button) return;
    const switcher = button.closest('.store-mode-switch, .academy-mode-switch');
    if (switcher) {
        switcher.querySelectorAll('a').forEach(item => item.classList.remove('pressed'));
        button.classList.add('pressed');
        window.setTimeout(() => button.classList.remove('pressed'), 460);
    }
}

function pulseProductCard(productId, effect = 'selected') {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const card = Array.from(document.querySelectorAll('.product-card[data-product-id]'))
        .find(element => element.dataset.productId === String(productId));
    if (!card) return;

    const selectedClass = effect === 'added' ? 'product-electric-added' : 'product-electric-selected';
    const previousTimer = productElectricTimers.get(card);
    if (previousTimer) window.clearTimeout(previousTimer);
    card.classList.remove('product-electric-selected', 'product-electric-added');
    window.requestAnimationFrame(() => {
        card.classList.add(selectedClass);
        const timer = window.setTimeout(() => {
            card.classList.remove(selectedClass);
            productElectricTimers.delete(card);
        }, effect === 'added' ? 800 : 600);
        productElectricTimers.set(card, timer);
    });
}

function getStoreUrl() {
    const settings = JSON.parse(localStorage.getItem('storeSettings')) || {};
    const url = (settings.website || DEFAULT_STORE_URL).trim();
    return url || DEFAULT_STORE_URL;
}

const CUSTOMER_SESSION_KEY = 'MASHILY_CUSTOMER_SESSION';
const CUSTOMER_SAVED_KEY = 'MASHILY_CUSTOMER_SAVED';

function getCustomerContactData() {
    try {
        const saved = JSON.parse(localStorage.getItem(CUSTOMER_SAVED_KEY) || 'null');
        if (saved && typeof saved === 'object') return saved;
        const session = JSON.parse(sessionStorage.getItem(CUSTOMER_SESSION_KEY) || 'null');
        return session && typeof session === 'object' ? session : {};
    } catch (error) {
        console.warn('تعذر استعادة بيانات التواصل المحفوظة على هذا الجهاز.', error);
        return {};
    }
}

function saveCustomerContactData(data) {
    const contact = {
        name: String(data.name || '').trim(),
        phone: String(data.phone || '').trim(),
        city: String(data.city || '').trim(),
        address: String(data.address || '').trim(),
        notes: String(data.notes || '').trim()
    };
    try {
        sessionStorage.setItem(CUSTOMER_SESSION_KEY, JSON.stringify(contact));
        if (document.querySelector('[data-remember-customer]:checked')) {
            localStorage.setItem(CUSTOMER_SAVED_KEY, JSON.stringify(contact));
        }
    } catch (error) {
        console.warn('تعذر حفظ بيانات التواصل في هذا المتصفح.', error);
    }
    return contact;
}

function syncCustomerContactField(field, value) {
    document.querySelectorAll(`[data-customer-field="${field}"]`).forEach(input => {
        if (input.value !== value) input.value = value;
    });
    const remember = localStorage.getItem(CUSTOMER_SAVED_KEY) !== null;
    document.querySelectorAll('[data-remember-customer]').forEach(checkbox => {
        checkbox.checked = remember;
    });
}

function initializeCustomerContactForms() {
    const customer = getCustomerContactData();
    ['name', 'phone', 'city', 'address', 'notes'].forEach(field => syncCustomerContactField(field, String(customer[field] || '')));

    document.querySelectorAll('[data-customer-field]').forEach(input => {
        input.addEventListener('input', () => {
            syncCustomerContactField(input.dataset.customerField, input.value);
            const contact = {};
            document.querySelectorAll('#product-checkout-dialog [data-customer-field]').forEach(field => {
                contact[field.dataset.customerField] = field.value;
            });
            try {
                sessionStorage.setItem(CUSTOMER_SESSION_KEY, JSON.stringify(contact));
                if (document.querySelector('[data-remember-customer]:checked')) {
                    localStorage.setItem(CUSTOMER_SAVED_KEY, JSON.stringify(contact));
                }
            } catch (error) {
                console.warn('تعذر تحديث بيانات التواصل المحفوظة.', error);
            }
        });
    });
    document.querySelectorAll('[data-remember-customer]').forEach(checkbox => {
        checkbox.addEventListener('change', () => {
            if (checkbox.checked) {
                const contact = {};
                checkbox.closest('form').querySelectorAll('[data-customer-field]').forEach(field => {
                    contact[field.dataset.customerField] = field.value;
                });
                try {
                    localStorage.setItem(CUSTOMER_SAVED_KEY, JSON.stringify(contact));
                } catch (error) {
                    console.warn('تعذر حفظ بيانات التواصل على هذا الجهاز.', error);
                }
            } else {
                localStorage.removeItem(CUSTOMER_SAVED_KEY);
            }
            document.querySelectorAll('[data-remember-customer]').forEach(otherCheckbox => {
                otherCheckbox.checked = checkbox.checked;
            });
        });
    });
}

function getCustomerFormData(form) {
    // بعض الحقول (المدينة / ملاحظات التوصيل) تظهر فقط مع الدفع عند الاستلام
    const readField = name => {
        const field = form.elements.namedItem(name);
        return field ? String(field.value || '').trim() : '';
    };
    return {
        name: readField('name'),
        phone: readField('phone'),
        city: readField('city'),
        address: readField('address'),
        notes: readField('notes')
    };
}

function validateCustomerContact(contact) {
    const phoneDigits = contact.phone
        .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x0660))
        .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 0x06F0))
        .replace(/\D/g, '');
    if (!contact.name || !contact.phone || !contact.address) {
        alert(getStoreSettingText('checkout_required_alert', 'من فضلك اكتب الاسم ورقم الهاتف والعنوان بالكامل.'));
        return false;
    }
    if (selectedPaymentMethod === 'cash' && !contact.city) {
        alert(getStoreSettingText('checkout_city_required_alert', 'من فضلك اكتب المحافظة / المدينة لتوصيل الطلب عند الاستلام.'));
        return false;
    }
    if (phoneDigits.length < 7 || phoneDigits.length > 15) {
        alert('من فضلك اكتب رقم هاتف صحيحاً من 7 إلى 15 رقماً.');
        return false;
    }
    return true;
}

function getWhatsAppNumber(value) {
    const digits = String(value || '')
        .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x0660))
        .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 0x06F0))
        .replace(/\D/g, '');
    // تحويل الرقم المحلي المصري (01xxxxxxxxx) إلى الصيغة الدولية (201xxxxxxxxx)
    if (/^01\d{9}$/.test(digits)) return '2' + digits;
    return digits;
}

function isStoreSettingEnabled(value, fallback = true) {
    if (value === undefined || value === null || String(value).trim() === '') return fallback;
    return !['لا', 'no', 'false', '0', 'off'].includes(String(value).trim().toLowerCase());
}

// قراءة إعدادات المتجر المحفوظة من ملف Excel (أو db.json كنسخة احتياطية)
function getStoreSettings() {
    try {
        const stored = JSON.parse(localStorage.getItem('storeSettings') || '{}');
        return stored && typeof stored === 'object' ? stored : {};
    } catch (error) {
        return {};
    }
}

// قراءة إعداد نصي واحد مع قيمة احتياطية
function getStoreSettingText(key, fallback = '') {
    const value = getStoreSettings()[key];
    const text = value === undefined || value === null ? '' : String(value).trim();
    return text || fallback;
}

// رمز العملة الظاهر بجوار الأسعار (قابل للتعديل من ورقة Settings)
function getCurrencyLabel() {
    return getStoreSettingText('currency_label', 'ج.م') || 'ج.م';
}

// تعبئة قوالب الرسائل القادمة من الإكسل: {name} {phone} {items} {total} ...
// السطر الذي يحتوي على رمز بلا قيمة يُحذف تلقائياً حتى لا تظهر أسطر فارغة في واتساب.
function formatStoreTemplate(template, values = {}) {
    const source = String(template || '').trim();
    if (!source) return '';
    const rendered = [];
    source.split(/\r?\n/).forEach(line => {
        let hasEmptyToken = false;
        const replaced = line.replace(/\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g, (match, key) => {
            const value = values[key];
            if (value === undefined || value === null || String(value).trim() === '') {
                hasEmptyToken = true;
                return '';
            }
            return String(value);
        });
        if (hasEmptyToken) return;
        rendered.push(replaced.replace(/[ \t]+$/, ''));
    });
    return rendered.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function openStoreForm(dialogId) {
    const dialog = document.getElementById(dialogId);
    if (dialog && typeof dialog.showModal === 'function') dialog.showModal();
}

function closeStoreForm(dialogId) {
    const dialog = document.getElementById(dialogId);
    if (dialog && dialog.open) dialog.close();
}

function getSelectedPaymentLabel() {
    if (selectedPaymentMethod === 'vodafone') return getStoreSettingText('payment_vodafone_label', 'فودافون كاش');
    if (selectedPaymentMethod === 'instapay') return getStoreSettingText('payment_instapay_label', 'InstaPay');
    // الدفع عند الاستلام لا يحمل أي بيانات بنكية
    return getStoreSettingText('payment_cash_label', 'الدفع عند الاستلام');
}

function updateProductOrderSummary() {
    const summary = document.getElementById('product-order-summary');
    const payment = document.getElementById('product-order-payment');
    if (!summary) return;
    summary.replaceChildren();
    cart.forEach(item => {
        const row = document.createElement('div');
        row.className = 'product-order-summary-row';
        const name = document.createElement('span');
        name.textContent = `${item.name} × ${item.qty}`;
        const price = document.createElement('strong');
        price.textContent = `${(Number(item.price) * Number(item.qty)).toLocaleString('ar-EG')} ${getCurrencyLabel()}`;
        row.append(name, price);
        summary.appendChild(row);
    });
    const total = document.createElement('div');
    total.className = 'product-order-summary-total';
    total.textContent = `الإجمالي: ${document.getElementById('total-price')?.innerText || '0'} ${getCurrencyLabel()}`;
    summary.appendChild(total);
    if (payment) payment.textContent = getSelectedPaymentLabel();
}

function getEnabledMaintenanceServices() {
    const services = JSON.parse(localStorage.getItem('storeMaintenanceServices') || '[]');
    return Array.isArray(services) ? services.filter(service => service && service.active !== false) : [];
}

function openMaintenanceRequest() {
    const settings = JSON.parse(localStorage.getItem('storeSettings') || '{}');
    if (!isStoreSettingEnabled(settings.maintenance_enabled)) return;

    const dialog = document.getElementById('maintenance-request-dialog');
    const intro = document.getElementById('maintenance-request-intro');
    const buttonLabel = document.getElementById('maintenance-button-label');
    const openButton = document.getElementById('maintenance-open-btn');
    const serviceSelect = document.getElementById('maintenance-service-select');
    const areaOptions = document.getElementById('maintenance-area-options');
    if (!dialog || !serviceSelect) return;
    if (intro) intro.textContent = String(settings.maintenance_intro || 'أرسل تفاصيل الجهاز والعطل، وسيتواصل معك فريق الصيانة لتأكيد الخطوات والتكلفة.').trim();
    if (buttonLabel) buttonLabel.textContent = String(settings.maintenance_button_label || 'طلب صيانة').trim();
    if (openButton) openButton.hidden = false;

    const services = getEnabledMaintenanceServices();
    serviceSelect.replaceChildren();
    const defaultOption = document.createElement('option');
    defaultOption.value = '';
    defaultOption.textContent = 'اختر الخدمة المطلوبة';
    serviceSelect.appendChild(defaultOption);
    services.forEach(service => {
        const option = document.createElement('option');
        option.value = String(service.title || '');
        option.textContent = service.description ? `${service.title} — ${service.description}` : service.title;
        serviceSelect.appendChild(option);
    });
    if (!services.length) {
        const option = document.createElement('option');
        option.value = 'صيانة عامة';
        option.textContent = 'صيانة عامة';
        serviceSelect.appendChild(option);
        serviceSelect.value = option.value;
    }

    if (areaOptions) {
        const areas = String(settings.maintenance_areas || '').split(/[|,\r\n]+/).map(area => area.trim()).filter(Boolean);
        areaOptions.replaceChildren(...areas.map(area => {
            const option = document.createElement('option');
            option.value = area;
            return option;
        }));
    }
    openStoreForm('maintenance-request-dialog');
}

function submitMaintenanceRequest(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const contact = getCustomerFormData(form);
    if (!validateCustomerContact(contact)) return;
    const settings = JSON.parse(localStorage.getItem('storeSettings') || '{}');
    const whatsappNumber = getWhatsAppNumber(settings.maintenance_whatsapp || settings.whatsapp);
    if (whatsappNumber.length < 7 || whatsappNumber.length > 15) {
        alert('رقم واتساب الصيانة غير مضبوط. يرجى التواصل مع المتجر.');
        return;
    }

    const service = String(form.elements.namedItem('service').value || '').trim();
    const device = String(form.elements.namedItem('device').value || '').trim();
    const model = String(form.elements.namedItem('model').value || '').trim();
    const issue = String(form.elements.namedItem('issue').value || '').trim();
    const area = String(form.elements.namedItem('area').value || '').trim();
    saveCustomerContactData(contact);
    const maintenanceTemplate = String(settings.maintenance_whatsapp_template || '').trim()
        || 'طلب صيانة جديد — متجر {brand}\nالاسم: {name}\nرقم الهاتف: {phone}\nالعنوان: {address}\nالمنطقة: {area}\nنوع الجهاز: {device}\nالماركة والموديل: {model}\nالخدمة المطلوبة: {service}\nوصف العطل: {issue}\nرابط المتجر: {url}';
    const message = formatStoreTemplate(maintenanceTemplate, {
        brand: String(settings.brand_name || 'مشالى').trim(),
        name: contact.name,
        phone: contact.phone,
        address: contact.address,
        area,
        device,
        model,
        service,
        issue,
        url: getStoreUrl(),
        store_url: getStoreUrl()
    });
    window.open(`https://wa.me/${whatsappNumber}?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
    const oldDialog = document.getElementById('maintenance-request-dialog');
    if (oldDialog && oldDialog.open) closeStoreForm('maintenance-request-dialog');
}

function initializeStandaloneMaintenance() {
    const settings = JSON.parse(localStorage.getItem('storeSettings') || '{}');
    initializeCustomerContactForms();
    const intro = document.getElementById('maintenance-page-intro');
    if (intro) intro.textContent = String(settings.maintenance_intro || 'سيتواصل فريق الصيانة معك لتأكيد نوع المشكلة والخطوات والتكلفة.').trim();
    const serviceSelect = document.getElementById('standalone-maintenance-service');
    if (serviceSelect) {
        const services = getEnabledMaintenanceServices();
        serviceSelect.replaceChildren();
        const placeholder = document.createElement('option');
        placeholder.value = '';
        placeholder.textContent = 'اختر الخدمة المطلوبة';
        serviceSelect.appendChild(placeholder);
        const entries = services.length ? services : [{title: 'صيانة عامة', description: ''}];
        entries.forEach(service => {
            const option = document.createElement('option');
            option.value = String(service.title || '').trim();
            option.textContent = service.description ? `${service.title} — ${service.description}` : service.title;
            serviceSelect.appendChild(option);
        });
    }
    const areas = String(settings.maintenance_areas || '').split(/[|,\r\n]+/).map(area => area.trim()).filter(Boolean);
    const areaList = document.getElementById('standalone-maintenance-areas');
    if (areaList) {
        areaList.replaceChildren(...areas.map(area => {
            const option = document.createElement('option');
            option.value = area;
            return option;
        }));
    }
}

function submitStandaloneMaintenance(event) {
    event.preventDefault();
    submitMaintenanceRequest(event);
}

function renderMaintenanceButton(settings = {}) {
    const button = document.getElementById('maintenance-open-btn');
    const label = document.getElementById('maintenance-button-label');
    if (!button) return;
    const enabled = isStoreSettingEnabled(settings.maintenance_enabled);
    button.hidden = !enabled;
    if (label) label.textContent = String(settings.maintenance_button_label || 'طلب صيانة').trim();
}

function getSafeExternalUrl(value) {
    const rawUrl = String(value || '').trim();
    if (!rawUrl) return '';
    const candidate = /^[a-z][a-z\d+.-]*:/i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
    try {
        const url = new URL(candidate);
        return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
    } catch (error) {
        return '';
    }
}

function renderStoreFooter(settings = {}, policies = []) {
    const footer = document.getElementById('store-footer');
    if (!footer) return;

    const brandName = String(settings.brand_name || 'مشالى').trim();
    const brandElement = document.getElementById('store-footer-brand');
    const descriptionElement = document.getElementById('store-footer-description');
    const copyrightElement = document.getElementById('store-footer-copyright');
    const contactHeading = document.getElementById('store-footer-contact-title');
    const socialHeading = document.getElementById('store-footer-social-title');
    const policyLink = document.getElementById('store-footer-policy-link');
    const maintenanceLink = document.getElementById('store-footer-maintenance-link');
    if (brandElement) brandElement.textContent = `متجر ${brandName}`;
    if (contactHeading) contactHeading.textContent = String(settings.footer_contact_heading || 'العنوان ومواعيد العمل').trim();
    if (socialHeading) socialHeading.textContent = String(settings.footer_social_heading || 'تابعنا وتواصل معنا').trim();
    if (policyLink) policyLink.textContent = String(settings.footer_policy_label || 'سياسة الاستبدال والاسترجاع').trim();
    const maintenanceLabel = String(settings.maintenance_button_label || 'طلب صيانة').trim();
    if (maintenanceLink) maintenanceLink.textContent = maintenanceLabel;
    const headerMaintenanceLabel = document.getElementById('maintenance-button-label');
    if (headerMaintenanceLabel) headerMaintenanceLabel.textContent = maintenanceLabel;
    if (maintenanceLink) maintenanceLink.hidden = !isStoreSettingEnabled(settings.maintenance_enabled);
    if (descriptionElement) {
        const description = String(settings.footer_description || '').trim();
        descriptionElement.textContent = description;
        descriptionElement.hidden = !description;
    }
    if (copyrightElement) {
        const copyrightTemplate = String(settings.footer_copyright_template || '').trim()
            || '© {year} متجر {brand} — جميع الحقوق محفوظة';
        copyrightElement.textContent = formatStoreTemplate(copyrightTemplate, {
            year: new Date().getFullYear(),
            brand: brandName,
            store_name: `متجر ${brandName}`
        }) || `© ${new Date().getFullYear()} متجر ${brandName} — جميع الحقوق محفوظة`;
    }

    const address = String(settings.footer_address || '').trim();
    const addressRow = document.getElementById('store-footer-address-row');
    const addressElement = document.getElementById('store-footer-address');
    const mapLink = document.getElementById('store-footer-map-link');
    const mapUrl = getSafeExternalUrl(settings.footer_maps_url);
    if (addressRow) addressRow.hidden = !address && !mapUrl;
    if (addressElement) addressElement.textContent = address;
    if (mapLink) {
        mapLink.hidden = !mapUrl;
        if (mapUrl) mapLink.href = mapUrl;
        else mapLink.removeAttribute('href');
    }

    const hours = String(settings.footer_working_hours || '').trim();
    const closedDays = String(settings.footer_closed_days || '').trim();
    const hoursRow = document.getElementById('store-footer-hours-row');
    const closedRow = document.getElementById('store-footer-closed-row');
    const hoursElement = document.getElementById('store-footer-hours');
    const closedElement = document.getElementById('store-footer-closed');
    if (hoursRow) hoursRow.hidden = !hours;
    if (closedRow) closedRow.hidden = !closedDays;
    if (hoursElement) hoursElement.textContent = hours;
    if (closedElement) {
        closedElement.textContent = closedDays ? `الإجازة الأسبوعية: ${closedDays}` : '';
    }

    const phone = String(settings.footer_phone || '').trim();
    const phoneNumber = phone.replace(/[^\d+]/g, '');
    const phoneRow = document.getElementById('store-footer-phone-row');
    const phoneElement = document.getElementById('store-footer-phone');
    if (phoneRow) phoneRow.hidden = !phoneNumber;
    if (phoneElement) {
        phoneElement.textContent = phone;
        if (phoneNumber) phoneElement.href = `tel:${phoneNumber}`;
        else phoneElement.removeAttribute('href');
    }
    const contactSection = document.getElementById('store-footer-contact');
    if (contactSection) {
        contactSection.hidden = !address && !mapUrl && !hours && !closedDays && !phoneNumber;
    }

    const socialLinks = [
        {key: 'footer_facebook_url', label: 'فيسبوك', icon: 'fab fa-facebook-f', className: 'facebook'},
        {key: 'footer_youtube_url', label: 'يوتيوب', icon: 'fab fa-youtube', className: 'youtube'},
        {key: 'footer_instagram_url', label: 'إنستغرام', icon: 'fab fa-instagram', className: 'instagram'},
        {key: 'footer_tiktok_url', label: 'تيك توك', icon: 'fab fa-tiktok', className: 'tiktok'},
        {key: 'footer_x_url', label: 'إكس', icon: 'fab fa-x-twitter', className: 'x'},
        {key: 'footer_telegram_url', label: 'تيليجرام', icon: 'fab fa-telegram', className: 'telegram'},
        {key: 'footer_snapchat_url', label: 'سناب شات', icon: 'fab fa-snapchat', className: 'snapchat'},
        {key: 'footer_linkedin_url', label: 'لينكدإن', icon: 'fab fa-linkedin-in', className: 'linkedin'}
    ].map(item => ({...item, url: getSafeExternalUrl(settings[item.key])})).filter(item => item.url);
    const whatsappNumber = String(settings.footer_whatsapp || settings.whatsapp || '').replace(/\D/g, '');
    if (whatsappNumber) {
        socialLinks.push({
            label: 'واتساب',
            icon: 'fab fa-whatsapp',
            className: 'whatsapp',
            url: `https://wa.me/${whatsappNumber}`
        });
    }

    const socialSection = document.getElementById('store-footer-social');
    const socialContainer = document.getElementById('store-footer-social-links');
    if (socialSection) socialSection.hidden = socialLinks.length === 0;
    if (socialContainer) {
        socialContainer.replaceChildren(...socialLinks.map(item => {
            const link = document.createElement('a');
            link.className = `store-footer-social-link ${item.className}`;
            link.href = item.url;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.setAttribute('aria-label', item.label);
            link.title = item.label;
            const icon = document.createElement('i');
            icon.className = item.icon;
            icon.setAttribute('aria-hidden', 'true');
            link.appendChild(icon);
            return link;
        }));
    }

    const activePolicies = Array.isArray(policies)
        ? policies.filter(policy => policy && String(policy.content || '').trim())
        : [];
    if (policyLink) policyLink.hidden = activePolicies.length === 0;
}

function openStorePolicy() {
    const dialog = document.getElementById('store-policy-dialog');
    const content = document.getElementById('store-policy-content');
    if (!dialog || !content) return;
    const policies = JSON.parse(localStorage.getItem('storeFooterPolicies')) || [];
    content.replaceChildren(...policies.filter(policy => policy && String(policy.content || '').trim()).map(policy => {
        const section = document.createElement('section');
        section.className = 'store-policy-section';
        const heading = document.createElement('h3');
        heading.textContent = policy.title || 'سياسة الاستبدال والاسترجاع';
        const paragraph = document.createElement('p');
        paragraph.textContent = policy.content;
        section.append(heading, paragraph);
        return section;
    }));
    if (typeof dialog.showModal === 'function') dialog.showModal();
}

function closeStorePolicy() {
    const dialog = document.getElementById('store-policy-dialog');
    if (dialog && dialog.open) dialog.close();
}

function getProductVideoSource(source) {
    try {
        const url = new URL(source);
        if (!['https:', 'http:'].includes(url.protocol)) return {type: 'invalid', src: ''};
        const host = url.hostname.toLowerCase().replace(/^www\./, '');
        let videoId = '';
        if (host === 'youtu.be') {
            videoId = url.pathname.split('/').filter(Boolean)[0] || '';
        } else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
            const pathParts = url.pathname.split('/').filter(Boolean);
            if (url.pathname === '/watch') videoId = url.searchParams.get('v') || '';
            else if (['embed', 'shorts', 'live'].includes(pathParts[0])) videoId = pathParts[1] || '';
        }
        if (/^[\w-]{11}$/.test(videoId)) {
            return {type: 'youtube', src: `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&playsinline=1`};
        }
        if (/\.(mp4|webm|ogg)$/i.test(url.pathname)) return {type: 'file', src: url.href};
        return {type: 'link', src: url.href};
    } catch (error) {
        return {type: 'invalid', src: ''};
    }
}

// تطبيق النصوص الظاهرة في الواجهة من ورقة Settings (بدلاً من نصوص ثابتة في الكود)
function applyStoreTextSettings(settings = {}) {
    const setText = (id, value) => {
        const text = String(value || '').trim();
        if (!text) return;
        document.querySelectorAll(`#${id}`).forEach(element => { element.textContent = text; });
    };
    const setPlaceholder = (id, value) => {
        const text = String(value || '').trim();
        if (!text) return;
        document.querySelectorAll(`#${id}`).forEach(element => { element.setAttribute('placeholder', text); });
    };
    const pageIsAcademy = Boolean(document.getElementById('academy-grid'));
    const splashFallback = pageIsAcademy ? 'جاري تحميل الأكاديمية...' : 'جاري تحميل المتجر...';
    const splashText = pageIsAcademy ? settings.academy_splash_text : settings.store_splash_text;
    setText('app-splash-text', String(splashText || '').trim() || splashFallback);
    setText('reels-loading-text', settings.reels_loading_text || 'جاري تحميل الريلز...');
    const reelsAriaLabels = [
        ['reels-home-link', settings.reels_home_link_aria_label || 'فتح المتجر'],
        ['reels-feed', settings.reels_feed_aria_label || 'فيديوهات ريلز المتجر'],
        ['reels-volume-slider', settings.reels_volume_aria_label || 'مستوى صوت الفيديو'],
        ['mobile-bottom-nav', settings.reels_bottom_nav_aria_label || 'تنقل المتجر']
    ];
    reelsAriaLabels.forEach(([id, label]) => {
        const element = document.getElementById(id);
        if (element) element.setAttribute('aria-label', String(label).trim());
    });
    setPlaceholder('search-input', settings.search_placeholder);
    setPlaceholder('academy-search', settings.academy_search_placeholder);
    setText('mode-store-label', String(settings.mode_store_label || '').trim() || 'المتجر');
    setText('mode-academy-label', String(settings.mode_academy_label || '').trim() || 'الفيديوهات التعليمية');
    setText('offers-catalog-title', String(settings.offers_title || '').trim() || 'تخفيضات');
    const expiredText = String(settings.offers_expired_text || '').trim() || 'انتهت التخفيضات';
    document.querySelectorAll('[data-offers-expired]').forEach(element => { element.textContent = expiredText; });
    setText('install-label', String(settings.install_button_label || '').trim() || 'تثبيت التطبيق');
    setText('cart-title', String(settings.cart_title || '').trim() || '🛒 السلة');
    setText('cart-payment-prompt', String(settings.cart_payment_prompt || '').trim() || 'طريقة الدفع المفضلة');
    setText('payment-cash-label', String(settings.payment_cash_label || '').trim() || 'الدفع عند الاستلام');
    setText('payment-vodafone-label', String(settings.payment_vodafone_label || '').trim() || 'فودافون كاش');
    setText('payment-instapay-label', String(settings.payment_instapay_label || '').trim() || 'InstaPay');
    setText('cart-checkout-label', String(settings.cart_checkout_label || '').trim() || 'تأكيد الطلب');
    setText('cart-clear-label', String(settings.cart_clear_label || '').trim() || 'إفراغ السلة');
    setText('cart-coupon-label', String(settings.cart_coupon_label || '').trim() || 'كوبون:');
    const couponInput = document.getElementById('coupon-input');
    const couponPlaceholder = String(settings.cart_coupon_placeholder || '').trim();
    if (couponInput && couponPlaceholder) couponInput.setAttribute('placeholder', couponPlaceholder);
    const couponButton = document.getElementById('cart-coupon-apply');
    const couponButtonLabel = String(settings.cart_coupon_apply_label || '').trim();
    if (couponButton && couponButtonLabel) couponButton.textContent = couponButtonLabel;
    setText('product-checkout-title', String(settings.checkout_title || '').trim() || 'تأكيد طلب المنتجات');
    setText('checkout-submit-label', String(settings.checkout_submit_label || '').trim() || 'متابعة إلى واتساب');
    setText('maintenance-submit-label', String(settings.maintenance_submit_label || '').trim() || 'إرسال طلب الصيانة عبر واتساب');
    setText('maintenance-request-title', String(settings.maintenance_form_title || '').trim() || 'طلب صيانة');
    const cartNote = document.getElementById('cart-note');
    if (cartNote) {
        const note = String(settings.cart_note || '').trim();
        cartNote.textContent = note;
        cartNote.hidden = !note;
    }
}

// تطبيق نصوص مقدمة المتجر (نصوص الترحيب) وألوانها وأحجامها من ورقة Settings
function applyStoreHeroSettings(settings = {}) {
    const hero = document.getElementById('store-hero');
    if (!hero) return;
    const enabled = isStoreSettingEnabled(settings.store_hero_enabled, true);
    const brandName = String(settings.brand_name || 'مشالى').trim();
    const texts = {
        'store-hero-kicker': String(settings.store_hero_kicker || settings.site_tagline || '').trim(),
        'store-hero-title': String(settings.store_hero_title || '').trim(),
        'store-hero-highlight': String(settings.store_hero_highlight || '').trim(),
        'store-hero-description': String(settings.store_hero_description || '').trim()
    };
    const hasContent = Object.values(texts).some(Boolean);
    hero.hidden = !enabled || !hasContent;
    if (hero.hidden) return;

    Object.entries(texts).forEach(([id, value]) => {
        const element = document.getElementById(id);
        if (!element) return;
        element.textContent = value;
        element.hidden = !value;
    });

    const applyColor = (id, value) => {
        const element = document.getElementById(id);
        if (!element) return;
        const color = String(value || '').trim();
        element.style.color = /^#[0-9a-f]{6}$/i.test(color) ? color : '';
    };
    applyColor('store-hero-kicker', settings.store_hero_kicker_color);
    applyColor('store-hero-title', settings.store_hero_title_color);
    applyColor('store-hero-highlight', settings.store_hero_highlight_color);
    applyColor('store-hero-description', settings.store_hero_description_color);

    const size = (value, min, max, fallback) => {
        const parsed = Number(value);
        return Number.isFinite(parsed) && parsed > 0 ? Math.min(max, Math.max(min, parsed)) : fallback;
    };
    hero.style.setProperty('--store-hero-kicker-size', `${size(settings.store_hero_kicker_size, 10, 28, 14)}px`);
    hero.style.setProperty('--store-hero-title-size', `${size(settings.store_hero_title_size, 12, 64, 45)}px`);
    hero.style.setProperty('--store-hero-description-size', `${size(settings.store_hero_description_size, 10, 26, 16)}px`);
}

// تحديث بيانات JSON-LD من نفس إعدادات الإكسل حتى تتوافق معها محركات البحث
function applyStructuredData(settings = {}) {
    const script = document.getElementById('store-jsonld');
    if (!script) return;
    const rawUrl = String(settings.website || getStoreUrl() || '').trim();
    const storeUrl = rawUrl ? (rawUrl.endsWith('/') ? rawUrl : `${rawUrl}/`) : DEFAULT_STORE_URL;
    const brandName = String(settings.brand_name || 'مشالى').trim();
    const logoPath = String(settings.brand_logo_image || 'logo.png').trim();
    const logoUrl = /^https?:/i.test(logoPath) ? logoPath : `${storeUrl}${logoPath.replace(/^\.?\//, '')}`;
    const phoneDigits = getWhatsAppNumber(settings.footer_phone || settings.whatsapp || settings.vodafone);
    const paymentLabels = [
        String(settings.payment_cash_label || '').trim() || 'الدفع عند الاستلام',
        String(settings.payment_vodafone_label || '').trim() || 'فودافون كاش',
        String(settings.payment_instapay_label || '').trim() || 'InstaPay'
    ];
    const city = String(settings.store_city || '').trim();
    const data = {
        '@context': 'https://schema.org',
        '@type': 'ElectronicsStore',
        '@id': `${storeUrl}#store`,
        name: brandName,
        alternateName: String(settings.site_name || '').trim() || brandName,
        url: storeUrl,
        logo: logoUrl,
        image: logoUrl,
        description: String(settings.site_description || '').trim() || `متجر ${brandName} للإلكترونيات والفيديوهات التعليمية`,
        priceRange: getCurrencyLabel(),
        currenciesAccepted: String(settings.currency_code || 'EGP').trim() || 'EGP',
        paymentAccepted: paymentLabels.join('، '),
        address: {
            '@type': 'PostalAddress',
            streetAddress: String(settings.footer_address || '').trim(),
            addressLocality: city,
            addressRegion: String(settings.store_region || '').trim(),
            addressCountry: String(settings.store_country || 'EG').trim() || 'EG'
        }
    };
    if (phoneDigits.length >= 7 && phoneDigits.length <= 15) {
        data.telephone = `+${phoneDigits}`;
        data.contactPoint = {
            '@type': 'ContactPoint',
            contactType: 'customer service',
            telephone: `+${phoneDigits}`,
            availableLanguage: ['ar']
        };
    }
    if (city) data.areaServed = { '@type': 'City', name: city };
    script.textContent = JSON.stringify(data, null, 2);
}

function applySiteBranding(settings) {
    const brandName = settings.brand_name || 'مشالى';
    const siteName = settings.site_name || `متجر ${brandName} | الإلكترونيات`;
    const academyName = settings.academy_name || `أكاديمية ${brandName} للإلكترونيات`;
    const siteDescription = settings.site_description || 'متجر إلكترونيات وفيديوهات تعليمية';
    const academyDescription = settings.academy_description || 'تعلّم خطوة بخطوة عبر دروس مصوّرة، وابحث عن الموضوع الذي تحتاجه أو تابع من حيث توقفت.';
    const pageIsAcademy = Boolean(document.getElementById('academy-grid'));
    const pageIsReels = Boolean(document.getElementById('reels-feed'));
    const reelsPageTitle = String(settings.reels_page_title || '').trim() || `ريلز ${brandName}`;
    const reelsTabTitle = String(settings.reels_tab_title || '').trim() || `ريلز متجر ${brandName}`;
    const pageTitle = pageIsAcademy
        ? `${academyName} | ${brandName}`
        : pageIsReels ? reelsTabTitle : siteName;
    document.title = pageTitle;

    const textValues = {
        'site-brand-name': brandName,
        'reels-store-label': String(settings.reels_home_link_label || '').trim() || `متجر ${brandName}`,
        'reels-page-title': reelsPageTitle,
        'store-academy-name': academyName,
        'academy-store-name': `متجر ${brandName}`,
        'academy-page-name': academyName,
        'academy-page-description': academyDescription,
        'academy-footer-text': formatStoreTemplate(
            String(settings.academy_footer_template || '').trim() || '© {year} {academy_name} - جميع الحقوق محفوظة',
            { year: new Date().getFullYear(), academy_name: academyName, brand: brandName }
        )
    };
    Object.entries(textValues).forEach(([id, value]) => {
        const element = document.getElementById(id);
        if (element && value) element.textContent = value;
    });
    const taglineElement = document.getElementById('site-tagline');
    if (taglineElement) {
        const tagline = String(settings.site_tagline || '').trim();
        taglineElement.textContent = tagline;
        taglineElement.hidden = !tagline;
    }
    const academyHeaderLink = document.getElementById('academy-header-link');
    if (academyHeaderLink) academyHeaderLink.setAttribute('aria-label', academyName);

    const description = pageIsAcademy ? academyDescription : siteDescription;
    const metaValues = {
        'site-meta-description': pageIsAcademy ? academyDescription : siteDescription,
        'site-og-title': pageTitle,
        'site-og-description': description,
        'site-twitter-title': pageTitle,
        'site-twitter-description': description,
        'academy-meta-description': academyDescription,
        'academy-og-title': pageTitle,
        'academy-og-description': academyDescription
    };
    Object.entries(metaValues).forEach(([id, value]) => {
        const meta = document.getElementById(id);
        if (meta) meta.setAttribute('content', value);
    });
    const academyIconUrl = getCampaignUrl(settings.academy_logo_image || 'video.png');
    ['academy-page-icon', 'store-academy-icon', 'academy-header-icon'].forEach(id => {
        const academyIcon = document.getElementById(id);
        if (academyIcon && academyIconUrl) academyIcon.src = academyIconUrl;
    });
    const brandLogoUrl = getCampaignUrl(settings.brand_logo_image || 'logo.png');
    if (brandLogoUrl) {
        document.querySelectorAll('.store-brand-logo').forEach(logo => {
            logo.src = brandLogoUrl;
            logo.alt = `شعار ${brandName}`;
        });
        ['site-favicon', 'site-apple-touch-icon', 'academy-favicon', 'academy-apple-touch-icon'].forEach(id => {
            const icon = document.getElementById(id);
            if (icon) icon.href = brandLogoUrl;
        });
        ['site-og-image', 'site-twitter-image', 'academy-og-image'].forEach(id => {
            const image = document.getElementById(id);
            if (image) image.setAttribute('content', brandLogoUrl);
        });
    }
    const appIcon192Url = getCampaignUrl(settings.app_icon_192 || 'icon-192.png');
    const configuredSplashImage = String(settings.app_splash_image || settings.brand_logo_image || '').trim();
    const defaultSplashImage = !configuredSplashImage || ['logo.png', './logo.png'].includes(configuredSplashImage.toLowerCase())
        ? 'logo-splash.png'
        : configuredSplashImage;
    const appSplashUrl = getCampaignUrl(defaultSplashImage);
    ['site-apple-touch-icon', 'academy-apple-touch-icon'].forEach(id => {
        const icon = document.getElementById(id);
        if (icon && appIcon192Url) icon.href = appIcon192Url;
    });
    const splashImage = document.getElementById('app-splash-image');
    if (splashImage && appSplashUrl) {
        splashImage.src = appSplashUrl;
        splashImage.alt = `شعار ${brandName}`;
    }
    const academyHero = document.querySelector('.academy-hero');
    const academyDescriptionColor = String(settings.academy_description_color || '').trim();
    const academyDescriptionSize = String(settings.academy_description_size || '').trim();
    const academyDescriptionElement = document.getElementById('academy-page-description');
    if (academyDescriptionElement) {
        if (/^#[0-9a-f]{6}$/i.test(academyDescriptionColor)) {
            academyDescriptionElement.style.color = academyDescriptionColor;
        }
        if (/^\d+(?:\.\d+)?$/.test(academyDescriptionSize)) {
            academyDescriptionElement.style.fontSize = `${Math.min(36, Math.max(12, Number(academyDescriptionSize)))}px`;
        }
    }
    document.querySelectorAll('meta[name="application-name"]').forEach(meta => {
        meta.setAttribute('content', settings.short_name || brandName);
    });

    const themeColor = /^#[0-9a-f]{6}$/i.test(String(settings.theme_color || ''))
        ? settings.theme_color
        : '#f7f9f8';
    document.querySelectorAll('meta[name="theme-color"]').forEach(meta => meta.setAttribute('content', themeColor));
    const splash = document.getElementById('app-splash');
    if (splash) splash.style.setProperty('--app-splash-color', themeColor);
    const website = String(settings.website || '').trim();
    if (website) {
        const canonical = document.querySelector('link[rel="canonical"]');
        if (canonical) canonical.href = pageIsAcademy ? `${website.replace(/\/$/, '')}/academy.html` : website;
        document.querySelectorAll('meta[property="og:url"]').forEach(meta => {
            meta.setAttribute('content', pageIsAcademy ? `${website.replace(/\/$/, '')}/academy.html` : website);
        });
    }
    applyStoreTextSettings(settings);
    applyStoreHeroSettings(settings);
    applyStructuredData(settings);
    applyMobileBottomNavigation(settings);
    initializeOneSignalPush(settings);
}

let reelsMuted = false;
let reelsVolume = 1;
let activeReelId = '';
let reelsIntersectionObserver = null;

function isReelActive(reel) {
    if (!reel || reel.active === false) return false;
    const now = Date.now();
    const starts = reel.starts ? parseOfferDate(reel.starts, false) : NaN;
    const ends = reel.ends ? parseOfferDate(reel.ends, true) : NaN;
    if (reel.starts && !Number.isFinite(starts)) return false;
    if (reel.ends && !Number.isFinite(ends)) return false;
    return (!Number.isFinite(starts) || starts <= now) && (!Number.isFinite(ends) || ends >= now);
}

function getReelProduct(reel) {
    if (!reel) return null;
    const id = String(reel.productId || '').trim();
    const name = String(reel.productName || '').trim();
    if (id) {
        const byId = products.find(product => String(product.id) === id);
        if (byId) return byId;
    }
    if (name) return products.find(product => String(product.name).trim() === name) || null;
    return null;
}

function getReelVideoMarkup(reel) {
    const poster = reel.image ? getCampaignUrl(reel.image) : '';
    const source = String(reel.url || '').trim();
    const provider = getReelProvider(source);
    const playbackLabel = getStoreSettingText('reels_playback_aria_label', 'اضغط لإيقاف الفيديو أو استئنافه');
    if (provider.type === 'file') {
        return `<video class="reel-video" preload="metadata" playsinline tabindex="0" aria-label="${escapeAcademyHtml(playbackLabel)}" onkeydown="if(event.key===' '||event.key==='Enter'){event.preventDefault();toggleReelPlayback(this)}" poster="${escapeAcademyHtml(poster)}">
            <source src="${escapeAcademyHtml(provider.src)}">
        </video>`;
    }
    if (provider.type === 'embed') {
        return `<div class="reel-embed"><iframe title="${escapeAcademyHtml(reel.title)}" data-reel-src="${escapeAcademyHtml(provider.src)}" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture; fullscreen; web-share" allowfullscreen></iframe></div>`;
    }
    if (provider.type === 'link') {
        const embedError = getStoreSettingText('reels_embed_error_text', 'يتعذر تضمين هذا الرابط هنا');
        const externalLinkLabel = getStoreSettingText('reels_external_link_label', 'مشاهدة على المنصة');
        return `<div class="reel-invalid"><i class="fas fa-arrow-up-right-from-square"></i><span>${escapeAcademyHtml(embedError)}</span><a href="${escapeAcademyHtml(provider.src)}" target="_blank" rel="noopener noreferrer">${escapeAcademyHtml(externalLinkLabel)}</a></div>`;
    }
    const invalidLinkText = getStoreSettingText('reels_invalid_link_text', 'الرابط غير صالح؛ أضف رابط فيديو عام أو رابطًا مباشرًا');
    return `<div class="reel-invalid"><i class="fas fa-video-slash"></i><span>${escapeAcademyHtml(invalidLinkText)}</span></div>`;
}

function getReelProgressMarkup(reel) {
    if (getReelProvider(String(reel.url || '').trim()).type !== 'file') return '';
    return `<div class="reel-progress-wrap">
        <input class="reel-progress-slider" type="range" min="0" max="1000" step="1" value="0" aria-label="موضع الفيديو" oninput="seekReelVideo(this)">
        <span class="reel-progress-time">0:00 / 0:00</span>
    </div>`;
}

function formatReelTime(value) {
    const seconds = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function updateReelProgress(video) {
    const item = video && video.closest('.reel-item');
    if (!item) return;
    const slider = item.querySelector('.reel-progress-slider');
    const timeLabel = item.querySelector('.reel-progress-time');
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    if (slider && duration && !item.classList.contains('is-seeking')) {
        slider.value = String(Math.round((video.currentTime / duration) * 1000));
    }
    if (timeLabel) timeLabel.textContent = `${formatReelTime(video.currentTime)} / ${formatReelTime(duration)}`;
}

function seekReelVideo(slider) {
    const item = slider && slider.closest('.reel-item');
    const video = item && item.querySelector('video');
    if (!video || !Number.isFinite(video.duration) || video.duration <= 0) return;
    video.currentTime = (Number(slider.value) / 1000) * video.duration;
    updateReelProgress(video);
}

function getReelProvider(source) {
    let url;
    try {
        url = new URL(source);
        if (!['https:', 'http:'].includes(url.protocol)) return {type: 'invalid'};
    } catch (error) {
        return {type: 'invalid'};
    }

    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    const path = url.pathname;
    const driveMatch = path.match(/^\/file\/d\/([^/]+)/i);
    const driveId = host === 'drive.google.com'
        ? (driveMatch ? driveMatch[1] : url.searchParams.get('id'))
        : '';
    if (driveId) {
        return {type: 'file', src: `https://drive.google.com/uc?export=download&id=${encodeURIComponent(driveId)}`};
    }

    const youtube = getProductVideoSource(url.href);
    if (youtube.type === 'youtube') {
        const embedUrl = new URL(youtube.src);
        embedUrl.searchParams.set('autoplay', '1');
        embedUrl.searchParams.set('controls', '1');
        embedUrl.searchParams.set('enablejsapi', '1');
        return {type: 'embed', src: embedUrl.href};
    }

    if (host === 'instagram.com' || host === 'm.instagram.com') {
        const match = path.match(/^\/(?:reel|reels|p|tv)\/([^/]+)/i);
        if (match) return {type: 'embed', src: `https://www.instagram.com/${path.split('/').filter(Boolean).slice(0, 2).join('/')}/embed/`};
    }

    if (host === 'facebook.com' || host === 'm.facebook.com' || host === 'web.facebook.com' || host === 'fb.watch') {
        const embedUrl = new URL('https://www.facebook.com/plugins/video.php');
        embedUrl.searchParams.set('href', url.href);
        embedUrl.searchParams.set('show_text', 'false');
        embedUrl.searchParams.set('autoplay', 'true');
        return {type: 'embed', src: embedUrl.href};
    }

    if (host === 'x.com' || host === 'twitter.com' || host === 'mobile.twitter.com') {
        const match = path.match(/\/status\/(\d+)/i);
        if (match) return {type: 'embed', src: `https://platform.twitter.com/embed/Tweet.html?id=${encodeURIComponent(match[1])}&dnt=true`};
    }

    if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) {
        const match = path.match(/\/video\/(\d+)/i);
        if (match) return {type: 'embed', src: `https://www.tiktok.com/player/v1/${encodeURIComponent(match[1])}?autoplay=1&loop=1&controls=1&music_info=0&description=0`};
    }

    if (host === 'vimeo.com' || host === 'player.vimeo.com') {
        const match = path.match(/\/(?:video\/)?(\d+)/i);
        if (match)         return {type: 'embed', src: `https://player.vimeo.com/video/${encodeURIComponent(match[1])}?autoplay=1&title=0&byline=0`};
    }

    if (/\.(mp4|webm|ogg|m4v)(?:$|[?#])/i.test(url.href)) return {type: 'file', src: url.href};
    return {type: 'link', src: url.href};
}

function initializeReelsPage() {
    const feed = document.getElementById('reels-feed');
    if (!feed) return;
    if (reelsIntersectionObserver) reelsIntersectionObserver.disconnect();
    reelsIntersectionObserver = null;
    const settings = getStoreSettings();
    const savedVolumeValue = localStorage.getItem('mashily_reels_volume');
    const savedVolume = savedVolumeValue === null ? NaN : Number(savedVolumeValue);
    if (Number.isFinite(savedVolume) && savedVolume >= 0 && savedVolume <= 1) {
        reelsVolume = savedVolume;
        reelsMuted = savedVolume === 0;
    } else {
        const configuredDefault = String(settings.reels_default_volume ?? '').trim();
        const defaultVolume = configuredDefault === '' ? 100 : Number(configuredDefault);
        reelsVolume = (Number.isFinite(defaultVolume) ? Math.max(0, Math.min(100, defaultVolume)) : 100) / 100;
        reelsMuted = reelsVolume === 0;
    }
    const slider = document.getElementById('reels-volume-slider');
    if (slider) slider.value = String(Math.round(reelsVolume * 100));
    syncReelsSoundButton();
    setupReelsVolumePopover();
    let reels = JSON.parse(localStorage.getItem('storeReels') || '[]').filter(isReelActive);
    if (!reels.length) {
        const emptyTitle = getStoreSettingText('reels_empty_title', 'لا توجد ريلز متاحة الآن');
        const emptyDescription = getStoreSettingText('reels_empty_description', 'أضف روابط الفيديو إلى ورقة Reels في الإكسيل.');
        const emptyLinkLabel = getStoreSettingText('reels_empty_link_label', 'العودة إلى المتجر');
        feed.innerHTML = `<div class="reels-empty"><i class="fas fa-clapperboard"></i><h1>${escapeAcademyHtml(emptyTitle)}</h1><p>${escapeAcademyHtml(emptyDescription)}</p><a href="index.html">${escapeAcademyHtml(emptyLinkLabel)}</a></div>`;
        return;
    }
    const savedId = sessionStorage.getItem('mashily_active_reel_id');
    const startIndex = Math.max(0, reels.findIndex(reel => String(reel.id) === savedId));
    feed.innerHTML = reels.map((reel, index) => {
        const product = getReelProduct(reel);
        const productAddLabel = String(reel.actionText || '').trim()
            || getStoreSettingText('reels_add_to_cart_label', 'أضف للسلة');
        const productAddAriaTemplate = getStoreSettingText(
            'reels_add_to_cart_aria_template',
            'إضافة {product} إلى السلة'
        );
        const productAddAria = formatStoreTemplate(productAddAriaTemplate, {product: product ? product.name : ''});
        const productToggleLabel = getStoreSettingText('reels_product_label', 'المنتج');
        const productHideLabel = getStoreSettingText('reels_product_hide_label', 'إخفاء المنتج');
        const shareLabel = getStoreSettingText('reels_share_label', 'شارك');
        const shareAriaLabel = getStoreSettingText('reels_share_aria_label', 'مشاركة الريلز عبر واتساب');
        const categoryFallback = getStoreSettingText('reels_default_category', 'عرض');
        const productMarkup = product ? `
            <div class="reel-product-card">
                <img src="${escapeAcademyHtml(getProductImageSource(product.image))}" alt="" onerror="this.onerror=null;this.src='images/default.svg'">
                <span><strong>${escapeAcademyHtml(product.name)}</strong><b>${Number(product.price || 0).toLocaleString('ar-EG')} ${getCurrencyLabel()}</b></span>
                <button type="button" class="reel-product-add" data-product-id="${escapeAcademyHtml(String(product.id))}" onclick="addReelProductFromButton(this)" aria-label="${escapeAcademyHtml(productAddAria || `إضافة ${product.name} إلى السلة`)}">
                    <i class="fas fa-cart-plus" aria-hidden="true"></i><span>${escapeAcademyHtml(productAddLabel)}</span>
                </button>
            </div>` : '';
        const productActionMarkup = product ? `
            <button type="button" class="reel-product-toggle" data-product-id="${escapeAcademyHtml(String(product.id))}" aria-label="${escapeAcademyHtml(productHideLabel)}" aria-expanded="true" onclick="toggleReelProductCard(this)">
                <i class="fas fa-tag" aria-hidden="true"></i><span>${escapeAcademyHtml(productToggleLabel)}</span>
            </button>` : '';
        return `<article class="reel-item" data-reel-id="${escapeAcademyHtml(reel.id)}">
            ${getReelVideoMarkup(reel)}
            ${getReelProgressMarkup(reel)}
            <div class="reel-play-indicator" aria-hidden="true"><i class="fas fa-play"></i></div>
            <div class="reel-shade"></div>
            <div class="reel-caption">
                <span class="reel-category">${escapeAcademyHtml(reel.category || categoryFallback)}</span>
                <h1>${escapeAcademyHtml(reel.title)}</h1>
                ${reel.description ? `<p>${escapeAcademyHtml(reel.description)}</p>` : ''}
            </div>
            <div class="reel-side-actions">
                ${productActionMarkup}
            </div>
            <button type="button" class="reel-share-button" onclick="shareReel(${JSON.stringify(String(reel.id))})" aria-label="${escapeAcademyHtml(shareAriaLabel)}"><i class="fab fa-whatsapp" aria-hidden="true"></i><span>${escapeAcademyHtml(shareLabel)}</span></button>
            <div class="reel-product-area">
                ${productMarkup}
            </div>
        </article>`;
    }).join('');

    setupReelObserver();
    window.setTimeout(() => {
        const item = feed.querySelectorAll('.reel-item')[startIndex];
        if (item) item.scrollIntoView({block: 'start'});
    }, 50);
}

function setupReelObserver() {
    const feed = document.getElementById('reels-feed');
    if (!feed) return;
    if (reelsIntersectionObserver) reelsIntersectionObserver.disconnect();
    reelsIntersectionObserver = null;
    const items = Array.from(feed.querySelectorAll('.reel-item'));
    items.forEach(item => {
        const video = item.querySelector('video');
        if (video) {
            video.addEventListener('ended', () => advanceToNextReel(item));
            video.addEventListener('timeupdate', () => updateReelProgress(video));
            video.addEventListener('loadedmetadata', () => updateReelProgress(video));
            video.addEventListener('durationchange', () => updateReelProgress(video));
            const progressSlider = item.querySelector('.reel-progress-slider');
            if (progressSlider) {
                progressSlider.addEventListener('pointerdown', () => item.classList.add('is-seeking'));
                progressSlider.addEventListener('pointerup', () => item.classList.remove('is-seeking'));
                progressSlider.addEventListener('pointercancel', () => item.classList.remove('is-seeking'));
                progressSlider.addEventListener('click', event => event.stopPropagation());
            }
            updateReelProgress(video);
        }
        item.addEventListener('click', event => {
            if (event.target.closest('button, a, input, select, textarea')) return;
            const itemVideo = item.querySelector('video');
            if (itemVideo) toggleReelPlayback(itemVideo);
        });
    });
    if (!('IntersectionObserver' in window)) {
        if (items[0]) activateReelItem(items[0]);
        return;
    }
    reelsIntersectionObserver = new IntersectionObserver(entries => {
        entries.forEach(entry => {
            if (entry.isIntersecting && entry.intersectionRatio >= 0.72) activateReelItem(entry.target);
        });
    }, {root: feed, threshold: [0.72]});
    items.forEach(item => reelsIntersectionObserver.observe(item));
}

function advanceToNextReel(item) {
    if (!isStoreSettingEnabled(getStoreSettings().reels_auto_advance, true)) return;
    if (!item || item.dataset.reelId !== activeReelId) return;
    const nextItem = item.nextElementSibling;
    if (!nextItem || !nextItem.classList.contains('reel-item')) return;
    nextItem.scrollIntoView({
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        block: 'start'
    });
}

function activateReelItem(item) {
    if (!item) return;
    const feed = document.getElementById('reels-feed');
    if (!feed) return;
    feed.querySelectorAll('.reel-item').forEach(other => {
        const video = other.querySelector('video');
        if (video && other !== item) {
            video.pause();
            video.currentTime = Math.min(video.currentTime, Math.max(0, video.duration || 0));
            other.classList.remove('is-paused-by-user', 'is-controls-visible', 'is-seeking');
            const controlsTimer = Number(other.dataset.controlsHideTimer);
            if (controlsTimer) window.clearTimeout(controlsTimer);
            delete other.dataset.controlsHideTimer;
        }
        const iframe = other.querySelector('.reel-embed iframe');
        if (iframe && other !== item) iframe.removeAttribute('src');
    });
    activeReelId = item.dataset.reelId || '';
    sessionStorage.setItem('mashily_active_reel_id', activeReelId);
    const video = item.querySelector('video');
    if (video) {
        video.muted = reelsMuted;
        video.volume = reelsVolume;
        video.play().then(() => item.classList.remove('is-paused-by-user')).catch(() => {
            if (!reelsMuted) {
                reelsMuted = true;
                video.muted = true;
                syncReelsSoundButton();
            }
        });
    }
    const iframe = item.querySelector('.reel-embed iframe[data-reel-src]');
    if (iframe && !iframe.hasAttribute('src')) iframe.src = iframe.dataset.reelSrc;
}

function toggleReelPlayback(video) {
    const item = video && video.closest('.reel-item');
    if (!item || video.tagName !== 'VIDEO') return;
    const controlsTimer = Number(item.dataset.controlsHideTimer);
    if (controlsTimer) window.clearTimeout(controlsTimer);
    if (video.paused) {
        video.play().then(() => {
            item.classList.remove('is-paused-by-user');
            item.classList.add('is-controls-visible');
            item.dataset.controlsHideTimer = String(window.setTimeout(() => {
                if (!video.paused) item.classList.remove('is-controls-visible');
                delete item.dataset.controlsHideTimer;
            }, 2500));
        }).catch(() => {});
    } else {
        video.pause();
        item.classList.add('is-paused-by-user');
        item.classList.add('is-controls-visible');
        delete item.dataset.controlsHideTimer;
    }
}

function toggleAllReelsSound() {
    const popover = document.getElementById('reels-volume-popover');
    const button = document.querySelector('.reels-sound-button');
    if (!popover) return;
    const opening = popover.hidden;
    if (opening) popover.hidden = false;
    else closeReelsVolumePopover();
    if (button) button.setAttribute('aria-expanded', String(opening));
    if (!opening) {
        reelsMuted = !reelsMuted;
    }
    document.querySelectorAll('.reel-item video').forEach(video => {
        video.muted = reelsMuted;
        video.volume = reelsMuted ? 0 : reelsVolume;
        if (!reelsMuted) video.play().catch(() => {});
    });
    syncReelsSoundButton();
}

function closeReelsVolumePopover() {
    const popover = document.getElementById('reels-volume-popover');
    const button = document.querySelector('.reels-sound-button');
    if (!popover || popover.hidden) return;
    popover.hidden = true;
    if (button) button.setAttribute('aria-expanded', 'false');
}

function setupReelsVolumePopover() {
    const wrap = document.querySelector('.reels-sound-wrap');
    const popover = document.getElementById('reels-volume-popover');
    const slider = document.getElementById('reels-volume-slider');
    if (!wrap || !popover || !slider || popover.dataset.dismissHandlers === 'bound') return;
    document.addEventListener('pointerdown', event => {
        if (!popover.hidden && !wrap.contains(event.target)) closeReelsVolumePopover();
    });
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape') closeReelsVolumePopover();
    });
    slider.addEventListener('pointerup', closeReelsVolumePopover);
    popover.dataset.dismissHandlers = 'bound';
}

function setReelsVolume(value) {
    const volume = Math.max(0, Math.min(100, Number(value) || 0)) / 100;
    reelsVolume = volume;
    reelsMuted = volume === 0;
    localStorage.setItem('mashily_reels_volume', String(volume));
    document.querySelectorAll('.reel-item video').forEach(video => {
        video.volume = volume;
        video.muted = reelsMuted;
    });
    document.querySelectorAll('.reel-embed iframe').forEach(iframe => {
        try {
            iframe.contentWindow.postMessage(JSON.stringify({
                event: 'command',
                func: reelsMuted ? 'mute' : 'setVolume',
                args: reelsMuted ? [] : [Math.round(volume * 100)]
            }), '*');
        } catch (error) {}
    });
    syncReelsSoundButton();
}

function syncReelsSoundButton() {
    const button = document.querySelector('.reels-sound-button');
    if (!button) return;
    button.innerHTML = `<i class="fas ${reelsMuted || reelsVolume === 0 ? 'fa-volume-mute' : 'fa-volume-up'}" aria-hidden="true"></i>`;
    button.setAttribute(
        'aria-label',
        getStoreSettingText(
            reelsMuted ? 'reels_sound_muted_label' : 'reels_sound_unmuted_label',
            reelsMuted ? 'تشغيل الصوت' : 'كتم الصوت'
        )
    );
}

function toggleReelProductCard(button) {
    const item = button && button.closest('.reel-item');
    const card = item && item.querySelector('.reel-product-card');
    if (!card) return;
    card.hidden = !card.hidden;
    button.setAttribute('aria-expanded', String(!card.hidden));
    button.setAttribute(
        'aria-label',
        getStoreSettingText(
            card.hidden ? 'reels_product_show_label' : 'reels_product_hide_label',
            card.hidden ? 'عرض المنتج' : 'إخفاء المنتج'
        )
    );
}

function addReelProduct(id) {
    addToCart(id);
}

function addReelProductFromButton(button) {
    const id = button && button.dataset.productId;
    if (id) addReelProduct(id);
}

function shareReel(id) {
    const reels = JSON.parse(localStorage.getItem('storeReels') || '[]');
    const reel = reels.find(item => String(item.id) === String(id));
    if (!reel) return;
    const url = `${getStoreUrl().replace(/\/$/, '')}/reels.html#${encodeURIComponent(id)}`;
    const text = `${reel.title}\n${reel.description || ''}\n${url}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
}

async function refreshReelsPage() {
    const feed = document.getElementById('reels-feed');
    const button = document.getElementById('mobile-nav-reels-button');
    if (!feed || (button && button.disabled)) return;
    if (button) {
        button.disabled = true;
        button.setAttribute('aria-busy', 'true');
    }
    closeReelsVolumePopover();
    document.querySelectorAll('.reel-item video').forEach(video => video.pause());
    try {
        await refreshStoreData();
        products = JSON.parse(localStorage.getItem('storeProducts') || '[]');
        const settings = JSON.parse(localStorage.getItem('storeSettings') || '{}');
        applySiteBranding(settings);
        sessionStorage.removeItem('mashily_active_reel_id');
        initializeReelsPage();
    } catch (error) {
        console.error('تعذر تحديث فيديوهات الريلز.', error);
    } finally {
        if (button) {
            button.disabled = false;
            button.removeAttribute('aria-busy');
        }
    }
}

function init() {
    if (document.getElementById('reels-feed')) {
        if (!storeInitializationPromise) {
            storeInitializationPromise = refreshStoreData().then(updated => {
                products = JSON.parse(localStorage.getItem('storeProducts')) || [];
                const settings = JSON.parse(localStorage.getItem('storeSettings') || '{}');
                applySiteBranding(settings);
                initializeReelsPage();
                return updated;
            }).catch(error => {
                console.warn('تعذر تحديث الريلز من الإكسيل.', error);
                products = JSON.parse(localStorage.getItem('storeProducts')) || [];
                const settings = JSON.parse(localStorage.getItem('storeSettings') || '{}');
                applySiteBranding(settings);
                initializeReelsPage();
                return false;
            });
        }
        return storeInitializationPromise;
    }
    if (document.getElementById('standalone-maintenance-form')) {
        if (!storeInitializationPromise) {
            storeInitializationPromise = refreshStoreData().then(updated => {
                const settings = JSON.parse(localStorage.getItem('storeSettings') || '{}');
                applySiteBranding(settings);
                applyPaymentSettings(settings);
                applyStoreTextSettings(settings);
                initializeStandaloneMaintenance();
                return updated;
            }).catch(error => {
                console.warn('تعذر تحديث بيانات الصيانة من الإكسيل.', error);
                initializeStandaloneMaintenance();
                return false;
            });
        }
        return storeInitializationPromise;
    }
    if (document.getElementById('standalone-cart-items')) {
        if (!storeInitializationPromise) {
            products = JSON.parse(localStorage.getItem('storeProducts')) || [];
            const settings = JSON.parse(localStorage.getItem('storeSettings')) || {};
            applySiteBranding(settings);
            applyPaymentSettings(settings);
            applyStoreTextSettings(settings);
            initializeCustomerContactForms();
            const savedTheme = localStorage.getItem('theme') || 'light';
            document.documentElement.setAttribute('data-theme', savedTheme);
            syncThemeMenuSelection(savedTheme);
            storeInitializationPromise = refreshStoreData().then(updated => {
                products = JSON.parse(localStorage.getItem('storeProducts')) || [];
                if (typeof renderStandaloneCart === 'function') renderStandaloneCart();
                return updated;
            }).catch(error => {
                console.warn('تعذر تحديث بيانات السلة من الإكسيل.', error);
                if (typeof renderStandaloneCart === 'function') renderStandaloneCart();
                return false;
            });
        }
        return storeInitializationPromise;
    }
    if (!storeInitializationPromise) storeInitializationPromise = initializeStore();
    return storeInitializationPromise;
}

function refreshStoreData() {
    return (async () => {
        let excelLoaded = false;
        if (typeof fetchStoreFromExcel === 'function') {
            try {
                const excelData = await fetchStoreFromExcel();
                if (excelData) {
                    applyStoreData(excelData);
                    excelLoaded = true;
                    console.log('✅ تم تحميل البيانات من ملف Excel');
                }
            } catch (error) {
                console.warn('تعذر تحديث البيانات من ملف Excel، سيتم تجربة المصدر الاحتياطي.', error);
            }
        }
        if (excelLoaded) {
            await loadDriveImageIndex();
            return true;
        }

        try {
            const response = await fetch('db.json?v=' + new Date().getTime());
            if (!response.ok) return false;
            const data = await response.json();
            if (typeof applyStoreData === 'function') {
                // db.json مطابق لملف Excel ويحمل نفس البنية، لذا يُطبّق بالكامل
                applyStoreData(data);
            } else {
                if(data.products) localStorage.setItem('storeProducts', JSON.stringify(data.products));
                if(data.categories) localStorage.setItem('storeCategories', JSON.stringify(data.categories));
                if(data.videos) localStorage.setItem('academyVideos', JSON.stringify(data.videos));
                if(data.ticker) localStorage.setItem('tickerText', data.ticker);
                if(data.proof) localStorage.setItem('proofText', data.proof);
                if(data.coupons) localStorage.setItem('storeCoupons', JSON.stringify(data.coupons));
            }
            await loadDriveImageIndex();
            return true;
        } catch (error) {
            console.log('وضع الأوفلاين أو لم يتم رفع ملف db.json بعد');
            return false;
        }
    })();
}

function applyPaymentSettings(settings) {
    // الدفع عند الاستلام: لا يتم عرض أي بيانات بنكية، فقط ملاحظة تعريفية
    const cashNoteEl = document.getElementById('payment-cash-note');
    if(cashNoteEl) cashNoteEl.innerText = String(settings.payment_cash_note || '').trim();
    if(settings.vodafone) {
        const vfEl = document.getElementById('vf-number-display');
        if(vfEl) vfEl.innerText = settings.vodafone;
    }
    if(settings.instapay) {
        const ipEl = document.getElementById('ip-username-display');
        if(ipEl) ipEl.innerText = settings.instapay;
    }
    if(settings.qr) {
        const qrContainer = document.getElementById('ip-qr-container');
        const qrImg = document.getElementById('ip-qr-image');
        if(qrContainer && qrImg) {
            qrImg.src = settings.qr;
            qrContainer.style.display = 'block';
        }
    }
    if(settings.whatsapp) {
        const waFloat = document.getElementById('wa-float-btn');
        if(waFloat) {
            const storeUrl = getStoreUrl();
            const brandName = String(settings.brand_name || 'مشالى').trim();
            const floatTemplate = String(settings.whatsapp_float_message || '').trim() || 'أريد تصفح المتجر: {store_url}';
            const greet = formatStoreTemplate(floatTemplate, { store_url: storeUrl, url: storeUrl, brand: brandName })
                || `أريد تصفح المتجر: ${storeUrl}`;
            waFloat.href = `https://wa.me/${getWhatsAppNumber(settings.whatsapp)}?text=${encodeURIComponent(greet)}`;
            waFloat.setAttribute('aria-label', String(settings.whatsapp_float_label || '').trim() || 'تواصل معنا على واتساب');
            waFloat.title = String(settings.whatsapp_float_label || '').trim() || 'تواصل معنا على واتساب';
        }
    }
}

function renderStoreTicker() {
    const tickerEl = document.getElementById('ticker-text');
    if (!tickerEl) return;
    if (storeTickerTimer) clearTimeout(storeTickerTimer);
    storeTickerTimer = null;

    let tickerMsgs = JSON.parse(localStorage.getItem('tickerMessages')) || [];
    if (tickerMsgs.length && typeof tickerMsgs[0] === 'string') {
        tickerMsgs = tickerMsgs.map(text => ({text, duration: 5, speed: 20}));
    }
    const hasExcelMessages = localStorage.getItem('tickerMessages') !== null;
    if (tickerMsgs.length === 0 && !hasExcelMessages) {
        const single = localStorage.getItem('tickerText');
        if (single) tickerMsgs = [{text: single, duration: 5, speed: 20}];
    }
    if (tickerMsgs.length === 0 && !hasExcelMessages) {
        tickerMsgs = [{text: '🔥 أهلاً بكم في متجر مشالى للإلكترونيات - جودة نثق بها 🔥', duration: 5}];
    }

    const tickerContainer = tickerEl.closest('.news-ticker');
    if (tickerMsgs.length === 0) {
        tickerEl.textContent = '';
        if (tickerContainer) tickerContainer.style.display = 'none';
        return;
    }
    if (tickerContainer) tickerContainer.style.display = '';

    let tickerIndex = 0;
    const showTickerMsg = () => {
        const message = tickerMsgs[tickerIndex];
        tickerEl.innerText = message.text;
        const duration = Number(message.duration) > 0 ? Number(message.duration) : 5;
        const speed = Number(message.speed) > 0 ? Number(message.speed) : 20;
        tickerEl.style.animation = 'none';
        void tickerEl.offsetWidth;
        tickerEl.style.animation = `ticker ${speed}s linear infinite`;
        storeTickerTimer = setTimeout(() => {
            tickerIndex = (tickerIndex + 1) % tickerMsgs.length;
            showTickerMsg();
        }, duration * 1000);
    };
    showTickerMsg();
}

function refreshStoreViewFromLocalData() {
    products = JSON.parse(localStorage.getItem('storeProducts')) || [];
    const storeSettings = JSON.parse(localStorage.getItem('storeSettings')) || {};
    const storePolicies = JSON.parse(localStorage.getItem('storeFooterPolicies')) || [];
    const cartAutoCloseSetting = String(storeSettings.cart_auto_close_seconds ?? '').trim();
    const parsedCartAutoClose = Number(cartAutoCloseSetting);
    cartAutoCloseSeconds = cartAutoCloseSetting && Number.isFinite(parsedCartAutoClose)
        ? Math.min(30, Math.max(0, parsedCartAutoClose))
        : 3;
    applySiteBranding(storeSettings);
    applyPaymentSettings(storeSettings);
    renderMaintenanceButton(storeSettings);
    renderStoreFooter(storeSettings, storePolicies);
    startSocialProof();
    renderStoreTicker();
    renderCategories();
    setupProductCategoryScrolling();
    applyProductFilters();
    renderOffersCatalog();
    updateStoreCatalogHeading();
    updateCartUI();
}

async function initializeStore() {
    window.setTimeout(hideAppSplash, 8000);
    const storeRefreshPromise = refreshStoreData();

    // تحميل البيانات للمتغيرات
    products = JSON.parse(localStorage.getItem('storeProducts')) || [];
    const storeSettings = JSON.parse(localStorage.getItem('storeSettings')) || {};
    const storePolicies = JSON.parse(localStorage.getItem('storeFooterPolicies')) || [];
    const cartAutoCloseSetting = String(storeSettings.cart_auto_close_seconds ?? '').trim();
    const parsedCartAutoClose = Number(cartAutoCloseSetting);
    cartAutoCloseSeconds = cartAutoCloseSetting && Number.isFinite(parsedCartAutoClose)
        ? Math.min(30, Math.max(0, parsedCartAutoClose))
        : 3;
    applySiteBranding(storeSettings);
    renderMaintenanceButton(storeSettings);
    renderStoreFooter(storeSettings, storePolicies);
    initializeCustomerContactForms();
    startSocialProof();

    // --- إضافة منتج تجريبي (للتجربة) ---
    // هذا المنتج سيظهر دائماً في البداية لتجربة التصميم الجديد
    // if (!products.some(p => p.id === 9999)) {
    //     products.unshift({
    //         id: 9999,
    //         name: "ساعة ذكية Ultra Pro (منتج تجريبي)",
    //         price: 1250,
    //         originalPrice: 1800,
    //         image: "https://img.freepik.com/free-photo/smart-watch-space-gray-aluminum-case-black-sport-band_1057-27347.jpg",
    //         images: [
    //             "https://img.freepik.com/free-photo/smart-watch-space-gray-aluminum-case-black-sport-band_1057-27347.jpg",
    //             "https://img.freepik.com/free-vector/realistic-fitness-trackers_23-2148530529.jpg",
    //             "https://img.freepik.com/free-photo/rendering-smart-home-device_23-2151039302.jpg"
    //         ],
    //         videos: ["https://www.w3schools.com/html/mov_bbb.mp4"], // فيديو تجريبي
    //         category: "الكل",
    //         stock: 5,
    //         status: "تجربة ✨",
    //         desc: "هذا منتج تجريبي لاختبار شكل النافذة الجديد ومعرض الصور. يتميز هذا المنتج بوجود صور متعددة ومواصفات كاملة لتجربة التكبير والتنسيق.",
    //         specs: ["شاشة AMOLED عالية الدقة", "بطارية تدوم طويلاً", "مقاومة للماء IP68", "دعم كامل للغة العربية", "حساسات رياضية دقيقة"]
    //     });
    // }

    // تحميل إعدادات الدفع المخصصة
    const settings = JSON.parse(localStorage.getItem('storeSettings')) || {};
    applyPaymentSettings(settings);
    syncCheckoutPaymentFields();

    // استبدال الافتراضي الداكن السابق بالفاتح مرة واحدة مع حفظ اختيار الزائر الصريح.
    let savedTheme = localStorage.getItem('theme');
    if (localStorage.getItem('mashily_theme_light_default_migrated') !== '1') {
        if (!localStorage.getItem('mashily_theme_user_selected') && (!savedTheme || savedTheme === 'dark')) {
            savedTheme = 'light';
            localStorage.setItem('theme', savedTheme);
        }
        localStorage.setItem('mashily_theme_light_default_migrated', '1');
    }
    savedTheme = savedTheme || 'light';
    document.documentElement.setAttribute('data-theme', savedTheme);
    if (!localStorage.getItem('theme')) localStorage.setItem('theme', savedTheme);
    
    const themeIcons = {
        'dark': 'fas fa-moon',
        'light': 'fas fa-sun',
        'white': 'fas fa-circle',
        'ocean': 'fas fa-water',
        'rose': 'fas fa-heart',
        'mint': 'fas fa-leaf',
        'neon': 'fas fa-bolt',
        'gold': 'fas fa-crown'
    };
    
    const themeColors = {
        'dark': '#9bb8a7',
        'light': '#5a8f7b',
        'white': '#2e8b57',
        'ocean': '#2f6f8f',
        'rose': '#c97b84',
        'mint': '#5b9a7e',
        'neon': '#00D4FF',
        'gold': '#FFD700'
    };
    
    const themeIcon = document.getElementById('theme-icon');
    if(themeIcon) {
        themeIcon.className = themeIcons[savedTheme] || 'fas fa-sun';
        themeIcon.style.color = themeColors[savedTheme] || '#5a8f7b';
    }
    syncThemeMenuSelection(savedTheme);

    // 2. تحديث شريط الأخبار من البيانات المحلية.
    renderStoreTicker();

    // 3. عرض الأقسام والمنتجات مع تأثير التحميل
    renderCategories();
    setupProductCategoryScrolling();
    setupOffersCarousel();
    showSkeletons();
    const hasCachedProducts = products.length > 0;
    requestAnimationFrame(() => {
        renderProducts(products);
        renderOffersCatalog();
        if (hasCachedProducts) hideAppSplash();
    });

    storeRefreshPromise.then(updated => {
        if (updated) refreshStoreViewFromLocalData();
        if (!hasCachedProducts) hideAppSplash();
        handleStoreDeepLink();
    }).catch(error => {
        console.error('تعذر تحديث بيانات المتجر.', error);
        if (!hasCachedProducts) hideAppSplash();
        handleStoreDeepLink();
    });

    updateCartUI();
    updateWishlistBadge();

    // 4. مستمع لوحة المفاتيح (إغلاق السلة أو بيانات المنتج بـ ESC)
    window.addEventListener('keydown', (e) => {
        if (e.key === "Escape") {
            toggleCart(false);
            closeWishlist();
            document.getElementById('theme-menu').style.display = 'none';
            hideAllInfos();
            closeProductModal(); // إغلاق نافذة المنتج
        }
    });

    // تفعيل تأثير التكبير في نافذة المنتج
    setupZoomEffect();

    // ضمان إغلاق السلة والمفضلة عند تحميل الصفحة (منع الفتح التلقائي على الموبايل)
    const wsGuard = document.getElementById('wishlist-sidebar');
    if (wsGuard) wsGuard.classList.remove('active');
    const ovGuard = document.getElementById('overlay');
    if (ovGuard) ovGuard.classList.remove('active');

    const popupDelaySetting = JSON.parse(localStorage.getItem('storeSettings') || '{}').campaign_popup_delay_seconds;
    const popupDelay = Number(popupDelaySetting);
    setTimeout(showStoreCampaignPopup, Number.isFinite(popupDelay) && popupDelay >= 0
        ? popupDelay * 1000
        : 500);
}

function getCampaignPage() {
    if (document.getElementById('academy-grid')) return 'academy';
    if (document.getElementById('products-grid')) return 'store';
    return '';
}

function hideAppSplash() {
    const splash = document.getElementById('app-splash');
    if (!splash || splash.classList.contains('is-hidden')) return;
    splash.classList.add('is-hidden');
    window.setTimeout(() => splash.remove(), 350);
}

function getCampaignUrl(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    try {
        const url = new URL(raw, window.location.href);
        return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
    } catch (error) {
        return '';
    }
}

function getActiveCampaignPopup() {
    const page = getCampaignPage();
    if (!page) return null;
    const settings = JSON.parse(localStorage.getItem('storeSettings') || '{}');
    if (!isStoreSettingEnabled(settings.campaign_popup_enabled, true)) return null;
    const popups = JSON.parse(localStorage.getItem('storePopups') || '[]');
    const now = Date.now();

    return popups.find(popup => {
        if (popup.active === false) return false;
        const location = String(popup.location || 'الكل').trim().toLowerCase();
        const targetsPage = ['الكل', 'all', 'المتجر والأكاديمية', 'المتجر والاكاديمية'].includes(location)
            || (page === 'store' && ['المتجر', 'store', 'shop'].includes(location))
            || (page === 'academy' && ['الأكاديمية', 'الاكاديمية', 'academy'].includes(location));
        if (!targetsPage) return false;

        const starts = popup.starts ? parseOfferDate(popup.starts, false) : NaN;
        const ends = popup.ends ? parseOfferDate(popup.ends, true) : NaN;
        if (popup.starts && !Number.isFinite(starts)) {
            console.warn('تم تجاهل نافذة ترويجية بسبب تاريخ بداية غير صالح:', popup.title);
            return false;
        }
        if (popup.ends && !Number.isFinite(ends)) {
            console.warn('تم تجاهل نافذة ترويجية بسبب تاريخ نهاية غير صالح:', popup.title);
            return false;
        }
        return (!Number.isFinite(starts) || starts <= now) && (!Number.isFinite(ends) || ends >= now);
    }) || null;
}

function isAcademyVideoOpen() {
    const modal = document.getElementById('video-player-modal');
    return Boolean(modal && modal.style.display === 'flex');
}

function showStoreCampaignPopup() {
    if (sessionStorage.getItem('mashily_campaign_shown_this_visit')) return;
    if (getCampaignPage() === 'academy' && isAcademyVideoOpen()) {
        setTimeout(showStoreCampaignPopup, 3000);
        return;
    }
    const campaign = getActiveCampaignPopup();
    if (!campaign) return;

    sessionStorage.setItem('mashily_campaign_shown_this_visit', '1');

    const page = getCampaignPage();
    const celebrationDuration = Math.max(1, Math.min(6, Number(campaign.celebrationDuration) || 2));
    const shouldCelebrate = Boolean(campaign.celebration)
        && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (shouldCelebrate) launchCampaignCelebration(celebrationDuration, campaign.decorations);

    const showDialog = () => {
        if (page === 'academy' && isAcademyVideoOpen()) {
            sessionStorage.removeItem('mashily_campaign_shown_this_visit');
            const celebration = document.querySelector('.store-campaign-celebration');
            if (celebration) celebration.remove();
            setTimeout(showStoreCampaignPopup, 3000);
            return;
        }
        const overlay = document.createElement('div');
        overlay.className = 'store-campaign-overlay';
        overlay.setAttribute('role', 'presentation');

        const dialog = document.createElement('section');
        dialog.className = 'store-campaign-dialog';
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-modal', 'true');
        dialog.setAttribute('aria-labelledby', 'store-campaign-title');

        const closeButton = document.createElement('button');
        closeButton.className = 'store-campaign-close';
        closeButton.type = 'button';
        closeButton.setAttribute('aria-label', 'إغلاق الإعلان');
        closeButton.innerHTML = '&times;';
        dialog.appendChild(closeButton);

        const type = document.createElement('span');
        type.className = 'store-campaign-type';
        type.textContent = campaign.type || 'إعلان';
        dialog.appendChild(type);

        const title = document.createElement('h2');
        title.id = 'store-campaign-title';
        title.textContent = campaign.title || 'أهلاً بك';
        dialog.appendChild(title);

        if (campaign.image) {
            const imageUrl = getCampaignUrl(campaign.image);
            if (imageUrl) {
                const image = document.createElement('img');
                image.className = 'store-campaign-image';
                image.src = imageUrl;
                image.alt = campaign.title || 'صورة العرض';
                image.loading = 'eager';
                dialog.appendChild(image);
            }
        }

        const message = document.createElement('p');
        message.className = 'store-campaign-message';
        message.textContent = campaign.message || '';
        dialog.appendChild(message);

        if (campaign.buttonText && campaign.buttonUrl) {
            const buttonUrl = getCampaignUrl(campaign.buttonUrl);
            if (buttonUrl) {
                const action = document.createElement('a');
                action.className = 'store-campaign-action';
                action.href = buttonUrl;
                action.textContent = campaign.buttonText;
                if (new URL(buttonUrl).origin !== window.location.origin) {
                    action.target = '_blank';
                    action.rel = 'noopener noreferrer';
                }
                dialog.appendChild(action);
            }
        }

        overlay.appendChild(dialog);
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('is-visible'));

        let closeTimer;
        const close = () => {
            clearTimeout(closeTimer);
            document.removeEventListener('keydown', onKeyDown);
            overlay.classList.remove('is-visible');
            setTimeout(() => overlay.remove(), 250);
        };
        const onKeyDown = event => {
            if (event.key === 'Escape') close();
        };
        closeButton.addEventListener('click', close);
        overlay.addEventListener('click', event => {
            if (event.target === overlay) close();
        });
        document.addEventListener('keydown', onKeyDown);
        const durationSetting = JSON.parse(localStorage.getItem('storeSettings') || '{}').campaign_popup_duration_seconds;
        const durationFallback = Number.isFinite(Number(durationSetting))
            ? Number(durationSetting)
            : 2;
        const duration = Math.max(1, Math.min(120, Number(campaign.duration) > 0 ? Number(campaign.duration) : durationFallback));
        closeTimer = setTimeout(close, duration * 1000);
        closeButton.focus();
    };

    if (shouldCelebrate) {
        setTimeout(showDialog, celebrationDuration * 1000);
    } else {
        showDialog();
    }
}

function launchCampaignCelebration(durationSeconds, decorations = ['🎈', '❤️', '🎉', '✨', '💛']) {
    const existing = document.querySelector('.store-campaign-celebration');
    if (existing) existing.remove();
    const layer = document.createElement('div');
    layer.className = 'store-campaign-celebration';
    layer.setAttribute('aria-hidden', 'true');

    const selectedDecorations = Array.isArray(decorations) && decorations.length
        ? decorations
        : ['🎈', '❤️', '🎉', '✨', '💛'];
    const particleCount = window.matchMedia('(max-width: 600px)').matches ? 44 : 56;
    for (let index = 0; index < particleCount; index++) {
        const particle = document.createElement('span');
        particle.className = 'campaign-particle';
        particle.textContent = selectedDecorations[Math.floor(Math.random() * selectedDecorations.length)];
        particle.style.setProperty('--particle-left', `${Math.random() * 100}%`);
        particle.style.setProperty('--particle-delay', `${Math.random() * Math.min(0.8, durationSeconds / 3)}s`);
        particle.style.setProperty('--particle-duration', `${durationSeconds}s`);
        particle.style.setProperty('--particle-drift', `${Math.round((Math.random() - 0.5) * 160)}px`);
        particle.style.setProperty('--particle-size', `${1.2 + Math.random() * 1.8}rem`);
        layer.appendChild(particle);
    }
    document.body.appendChild(layer);
    setTimeout(() => layer.remove(), (durationSeconds + 1) * 1000);
}

// --- وظائف الثيمات ---
function toggleThemeMenu(event) {
    if (event) event.stopPropagation();
    const menu = document.getElementById('theme-menu');
    if (!menu) return;
    menu.style.display = menu.style.display === 'grid' ? 'none' : 'grid';
    if (menu.style.display === 'grid') {
        const selected = document.documentElement.getAttribute('data-theme') || localStorage.getItem('theme') || 'dark';
        syncThemeMenuSelection(selected);
    }
}

function syncThemeMenuSelection(themeName) {
    const colors = {
        dark: '#9bb8a7', light: '#5a8f7b', white: '#2e8b57',
        ocean: '#2f6f8f', rose: '#c97b84', mint: '#5b9a7e',
        neon: '#00D4FF', gold: '#FFD700'
    };
    document.querySelectorAll('[data-theme-choice]').forEach(button => {
        const active = button.dataset.themeChoice === themeName;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', active ? 'true' : 'false');
        if (active) button.style.setProperty('--theme-choice-color', colors[themeName] || '#5a8f7b');
    });
    const themeIcon = document.getElementById('theme-icon');
    if (themeIcon) themeIcon.style.color = colors[themeName] || '#5a8f7b';
}

function setTheme(themeName, event) {
    if (event) {
        event.stopPropagation();
        event.preventDefault();
    }
    
    document.documentElement.setAttribute('data-theme', themeName);
    localStorage.setItem('theme', themeName);
    localStorage.setItem('mashily_theme_user_selected', '1');
    
    const icons = {
        'dark': 'fas fa-moon',
        'light': 'fas fa-sun',
        'white': 'fas fa-circle',
        'ocean': 'fas fa-water',
        'rose': 'fas fa-heart',
        'mint': 'fas fa-leaf',
        'neon': 'fas fa-bolt',
        'gold': 'fas fa-crown'
    };
    
    const colors = {
        'dark': '#9bb8a7',
        'light': '#5a8f7b',
        'white': '#2e8b57',
        'ocean': '#2f6f8f',
        'rose': '#c97b84',
        'mint': '#5b9a7e',
        'neon': '#00D4FF',
        'gold': '#FFD700'
    };
    
    const themeIcon = document.getElementById('theme-icon');
    if(themeIcon) {
        themeIcon.className = icons[themeName] || 'fas fa-moon';
        themeIcon.style.color = colors[themeName] || '#9bb8a7';
        const iconButton = themeIcon.closest('.market-icon-button');
        if (iconButton) {
            iconButton.style.setProperty('--theme-active-color', colors[themeName] || '#9bb8a7');
            iconButton.classList.remove('theme-icon-pulse');
            void iconButton.offsetWidth;
            iconButton.classList.add('theme-icon-pulse');
            window.setTimeout(() => iconButton.classList.remove('theme-icon-pulse'), 520);
        }
    }
    document.querySelectorAll('[data-theme-choice]').forEach(button => {
        const active = button.dataset.themeChoice === themeName;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    syncThemeMenuSelection(themeName);
    
    // إغلاق القائمة
    const menu = document.getElementById('theme-menu');
    if(menu) menu.style.display = 'none';
}

// إغلاق menu الثيمات عند الضغط بعيد عنه
document.addEventListener('click', function(event) {
    const themeMenu = document.getElementById('theme-menu');
    const themeContainer = event.target.closest('[style*="position:relative"]');
    
    if (!themeContainer && themeMenu && themeMenu.style.display !== 'none') {
        themeMenu.style.display = 'none';
    }
});

function toggleDarkMode() {
    const current = document.documentElement.getAttribute('data-theme') || 'dark';
    const target = current === 'dark' ? 'light' : 'dark';
    setTheme(target);
}

function renderProductCountdown(product, variant = '') {
    const endTime = parseOfferDate(product.offerEnds, true);
    return `
        <div class="countdown-timer offers-countdown product-offer-countdown ${variant}" data-ends="${escapeAcademyHtml(endTime)}" role="timer" aria-label="الوقت المتبقي على العرض">
            <span class="offers-countdown-unit"><strong data-product-unit="days">0</strong><small>يوم</small></span>
            <span class="offers-countdown-unit"><strong data-product-unit="hours">00</strong><small>ساعة</small></span>
            <span class="offers-countdown-unit"><strong data-product-unit="minutes">00</strong><small>دقيقة</small></span>
            <span class="offers-countdown-unit"><strong data-product-unit="seconds">00</strong><small>ثانية</small></span>
        </div>`;
}

// دالة مساعدة لإنشاء كارت المنتج (لإعادة الاستخدام)
function createProductCard(p, index = 0, animateEntrance = false) {
    const isOut = p.stock === 'out';
    const hasTimer = isProductOfferActive(p);
    const cartQuantity = getProductCartQuantity(p.id);
    const oldPrice = p.originalPrice || p.oldPrice;
    const discountPercent = oldPrice ? Math.round(((oldPrice - p.price) / oldPrice) * 100) : 0;
    const hasDiscount = Number(oldPrice) > Number(p.price);
    const currencyLabel = getCurrencyLabel();
    
    return `
    <div class="product-card ${isOut ? 'product-unavailable' : ''} ${animateEntrance ? 'store-entrance' : ''}" data-product-id="${escapeAcademyHtml(p.id)}" ${animateEntrance ? `style="--entrance-index:${Math.min(index, 11)}"` : ''} onclick="if(!event.target.closest('button,a,input,select,textarea')) openProductDetails(${p.id})" onmouseleave="hideAllInfos()">
        <button class="share-btn" type="button" onclick="shareProduct(${p.id}, event)" title="مشاركة عبر واتساب" aria-label="مشاركة ${escapeAcademyHtml(p.name)} عبر واتساب">
            <i class="fab fa-whatsapp" aria-hidden="true"></i>
        </button>
        <div class="img-container" onclick="openProductDetails(${p.id})">
            <button class="product-cart-overlay" type="button" data-product-id="${escapeAcademyHtml(p.id)}" ${isOut ? 'disabled' : ''} onclick="addToCart(${p.id}, 1, event, true)" aria-label="إضافة ${escapeAcademyHtml(p.name)} إلى السلة وفتحها" title="${isOut ? 'غير متوفر' : 'أضف للسلة وافتحها'}">
                <i class="fas fa-cart-plus" aria-hidden="true"></i>
                <span class="product-cart-quantity ${cartQuantity ? '' : 'is-empty'}" aria-live="polite">${cartQuantity || ''}</span>
            </button>
            ${!isOut && p.status ? `<div class="pro-badge ${p.status==='عرض خاص'?'offer':''}">${p.status}</div>` : ''}
            ${discountPercent > 0 ? `<div class="product-discount-badge">خصم ${discountPercent}%</div>` : ''}
            <img src="${escapeAcademyHtml(getProductImageSource(p.image))}" alt="${escapeAcademyHtml(p.name)}" onerror="this.onerror=null;this.src='images/default.svg'">
            ${isOut ? '<div class="out-badge">غير متوفر حالياً ❌</div>' : ''}
            <div class="product-info-overlay">${p.desc || 'منتج أصلي من متجر مشالي'}</div>
        </div>
        <div class="product-details">
            ${renderProductRating(p)}
            <h4><button class="product-title-btn" type="button" onclick="openProductDetails(${p.id})">${p.name}</button></h4>
            <div class="price-tag">
                <span class="sale-price">${p.price} <small>${currencyLabel}</small></span>
                ${hasDiscount ? `<span class="old-price"><span>السعر قبل الخصم</span><s>${oldPrice} ${currencyLabel}</s></span>` : ''}
            </div>
            ${hasTimer ? renderProductCountdown(p) : ''}
        </div>
    </div>
    `;
}

// --- وظائف نافذة تفاصيل المنتج (Modal & Gallery) ---
let currentGalleryIndex = 0;
let currentProductImages = [];
let galleryZoomReset = null;
let productModalHistoryState = false;
let cartAutoCloseTimer = null;
let cartAutoCloseSeconds = 3;

function openProductDetails(id) {
    const product = products.find(p => p.id === id);
    if (!product) return;
    pulseProductCard(id);

    // إعداد الصور
    const productImages = Array.isArray(product.images)
        ? product.images
        : (product.images ? String(product.images).split(/[|\r\n]+/) : []);
    const imageSources = [...new Set([product.image, ...productImages].map(src => String(src || '').trim()).filter(Boolean))];
    currentProductImages = imageSources.map(src => ({type: 'image', src}));
    
    if (product.videos && product.videos.length > 0) {
        product.videos.forEach(src => currentProductImages.push({type: 'video', src: src}));
    }

    currentGalleryIndex = 0;
    updateGallery();

    // تعبئة البيانات
    document.getElementById('modal-title').innerText = product.name;
    
    // --- عرض التفاصيل الكاملة (ميتا داتا) ---
    const oldPrice = product.originalPrice || product.oldPrice;
    const discountPercent = oldPrice ? Math.round(((oldPrice - product.price) / oldPrice) * 100) : 0;
    const hasTimer = isProductOfferActive(product);
    
    let metaHTML = '';
    
    // 1. شارة الحالة
    if (product.status) {
        metaHTML += `<span style="background:var(--primary); color:white; padding:4px 12px; border-radius:20px; font-size:0.85rem; font-weight:bold; box-shadow:0 2px 5px rgba(0,0,0,0.1);">${product.status}</span>`;
    }
    
    // 2. شارة الخصم
    if (discountPercent > 0) {
        metaHTML += `<span style="background:#e74c3c; color:white; padding:4px 12px; border-radius:20px; font-size:0.85rem; font-weight:bold; box-shadow:0 2px 5px rgba(231, 76, 60, 0.3);">خصم ${discountPercent}%</span>`;
    }
    
    // 3. حالة المخزون
    const availabilityColor = product.stock === 'out' ? '#95a5a6' : '#27ae60';
    metaHTML += `<span style="background:${availabilityColor}; color:white; padding:4px 12px; border-radius:20px; font-size:0.85rem; font-weight:bold;">${getProductAvailabilityText(product.stock)}</span>`;

    const productRating = renderProductRating(product);
    if (productRating) metaHTML += productRating;

    // 4. عداد العرض (كامل العرض)
    if (hasTimer) {
        metaHTML += renderProductCountdown(product, 'product-offer-countdown-modal');
    }

    const metaContainer = document.getElementById('modal-meta');
    if(metaContainer) metaContainer.innerHTML = metaHTML;
    // ---------------------------------------

    document.getElementById('modal-desc').innerText = product.description;
    
    // السعر
    const currencyLabel = getCurrencyLabel();
    const priceHTML = `
        ${oldPrice ? `<s style="color:#999; font-size:1.1rem; margin-left:10px;">${oldPrice} ${currencyLabel}</s> ` : ''}
        <span style="font-size:1.5rem; color:var(--primary);">${product.price} ${currencyLabel}</span>
    `;
    document.getElementById('modal-price-area').innerHTML = priceHTML;

    // المواصفات
    const specsHTML = product.specs ? 
        `<strong>المواصفات:</strong><ul style="margin:5px 20px 0 0;">${product.specs.map(s => `<li>${s}</li>`).join('')}</ul>` : '';
    document.getElementById('modal-specs').innerHTML = specsHTML;

    // زر الإضافة
    const btn = document.getElementById('modal-add-btn');
    if (product.stock === 'out') {
        btn.innerText = 'غير متوفر';
        btn.style.background = '#95a5a6';
        btn.onclick = null;
        btn.disabled = true;
    } else {
        btn.innerText = 'إضافة للسلة';
        btn.style.background = 'var(--primary)';
        btn.disabled = false;
        btn.onclick = () => { addToCart(product.id); closeProductModal(); };
    }

    // زر المفضلة في النافذة المنبثقة
    const wishlistBtn = document.getElementById('modal-wishlist-btn');
    const wishlist = JSON.parse(localStorage.getItem('MASHILY_WISHLIST')) || [];
    const isInWishlist = wishlist.some(item => item.id === product.id);
    
    // دالة لتحديث شكل الزر في النافذة
    const updateModalWishlistUI = (active) => {
        const icon = wishlistBtn.querySelector('i');
        if (active) {
            wishlistBtn.style.background = '#ffebee';
            wishlistBtn.style.color = '#e74c3c';
            wishlistBtn.style.borderColor = '#e74c3c';
            icon.className = 'fas fa-heart';
        } else {
            wishlistBtn.style.background = '#f5f5f5';
            wishlistBtn.style.color = '#777';
            wishlistBtn.style.borderColor = '#ddd';
            icon.className = 'far fa-heart';
        }
    };
    updateModalWishlistUI(isInWishlist);

    wishlistBtn.onclick = () => {
        let currentWishlist = JSON.parse(localStorage.getItem('MASHILY_WISHLIST')) || [];
        const index = currentWishlist.findIndex(item => item.id === product.id);
        
        // البحث عن الزر المقابل في الشبكة لتحديثه أيضاً
        const gridBtn = document.querySelector(`.wishlist-btn[onclick*="toggleWishlist(${product.id},"]`);
        
        if (index > -1) {
            currentWishlist.splice(index, 1);
            updateModalWishlistUI(false);
            if(gridBtn) gridBtn.classList.remove('active');
        } else {
            currentWishlist.push({
                id: product.id,
                name: product.name,
                price: product.price,
                image: product.image,
                addedAt: new Date().toISOString()
            });
            updateModalWishlistUI(true);
            if(gridBtn) gridBtn.classList.add('active');
        }
        localStorage.setItem('MASHILY_WISHLIST', JSON.stringify(currentWishlist));
        updateWishlistBadge();
    };

    // زر المشاركة
    const shareBtn = document.getElementById('modal-share-btn');
    if(shareBtn) {
        shareBtn.onclick = event => shareProduct(product.id, event);
    }

    // Add a history entry so the mobile back button closes details before leaving the store.
    const modal = document.getElementById('product-details-modal');
    if (modal.style.display !== 'flex') {
        history.pushState({...history.state, mashilyProductModal: product.id}, '', location.href);
        productModalHistoryState = true;
    }
    modal.style.display = 'flex';
}

function closeProductModal(fromHistory = false) {
    const modal = document.getElementById('product-details-modal');
    if (!modal || modal.style.display === 'none') return;
    modal.style.display = 'none';
    if (productModalHistoryState) {
        productModalHistoryState = false;
        if (!fromHistory) history.back();
    }
}

window.addEventListener('popstate', () => {
    const modal = document.getElementById('product-details-modal');
    if (modal && modal.style.display !== 'none') closeProductModal(true);
});

function updateGallery() {
    const item = currentProductImages[currentGalleryIndex];
    const img = document.getElementById('modal-img');
    const videoContainer = document.getElementById('modal-video');
    const container = document.querySelector('.gallery-container');
    if (!img || !videoContainer || !container) return;
    resetGalleryZoom();

    if (!item) {
        img.style.display = 'none';
        videoContainer.style.display = 'none';
        videoContainer.innerHTML = '';
        container.style.cursor = 'default';
    } else if (item.type === 'image') {
        img.style.display = 'block';
        videoContainer.style.display = 'none';
        videoContainer.innerHTML = '';
        img.src = getProductImageSource(item.src);
        container.style.cursor = 'zoom-in';
    } else {
        img.style.display = 'none';
        videoContainer.style.display = 'flex';
        const videoUrl = getProductVideoSource(item.src);
        if (videoUrl.type === 'youtube') {
            videoContainer.innerHTML = `<iframe src="${videoUrl.src}" title="فيديو المنتج" style="width:100%; height:100%; border:0; border-radius:8px;" allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>`;
        } else if (videoUrl.type === 'file') {
            videoContainer.innerHTML = `<video controls playsinline preload="metadata" style="max-width:100%; max-height:100%; border-radius:8px; box-shadow:0 4px 15px rgba(0,0,0,0.2);"><source src="${videoUrl.src}">المتصفح لا يدعم الفيديو.</video>`;
        } else if (videoUrl.type === 'invalid') {
            videoContainer.textContent = 'رابط الفيديو غير صالح؛ استخدم رابط HTTPS أو HTTP.';
        } else {
            videoContainer.innerHTML = `<a href="${videoUrl.src}" target="_blank" rel="noopener noreferrer">فتح الفيديو في نافذة جديدة</a>`;
        }
        container.style.cursor = 'default';
    }

    // تحديث النقاط
    const dotsContainer = document.getElementById('modal-dots');
    if (dotsContainer) dotsContainer.innerHTML = currentProductImages.map((_, i) => 
        `<div class="dot ${i === currentGalleryIndex ? 'active' : ''}" onclick="currentGalleryIndex=${i}; updateGallery()"></div>`
    ).join('');

    // تحديث المصغرات (Thumbnails)
    const thumbsContainer = document.getElementById('modal-thumbnails');
    if(thumbsContainer) {
        thumbsContainer.innerHTML = currentProductImages.map((item, i) => {
            const activeClass = i === currentGalleryIndex ? 'active' : '';
            if (item.type === 'image') {
                return `<img src="${escapeAcademyHtml(getProductImageSource(item.src))}" class="thumbnail-img ${activeClass}" onclick="currentGalleryIndex=${i}; updateGallery()">`;
            } else {
                return `<div class="thumbnail-img ${activeClass}" onclick="currentGalleryIndex=${i}; updateGallery()" style="display:flex; align-items:center; justify-content:center; background:#000; color:#fff; font-size:1.5rem; cursor:pointer; border-radius:8px; width:60px; height:60px;"><i class="fas fa-play"></i></div>`;
            }
        }).join('');
        
        // إخفاء المصغرات إذا كانت صورة واحدة فقط
        thumbsContainer.style.display = currentProductImages.length > 1 ? 'flex' : 'none';
    }
    
    // إخفاء الأسهم إذا صورة واحدة
    document.querySelectorAll('.gallery-btn').forEach(btn => btn.style.display = currentProductImages.length > 1 ? 'flex' : 'none');
}

function changeGalleryImage(dir) {
    if (!currentProductImages.length) return;
    currentGalleryIndex += dir;
    if (currentGalleryIndex >= currentProductImages.length) currentGalleryIndex = 0;
    if (currentGalleryIndex < 0) currentGalleryIndex = currentProductImages.length - 1;
    updateGallery();
}

function resetGalleryZoom() {
    const container = document.querySelector('.gallery-container');
    const img = document.getElementById('modal-img');
    if (!container || !img) return;
    if (galleryZoomReset) {
        galleryZoomReset();
        return;
    }
    container.classList.remove('is-zoomed', 'is-panning');
    img.style.transform = 'translate3d(0, 0, 0) scale(1)';
    img.style.transformOrigin = 'center center';
}

function setupZoomEffect() {
    const container = document.querySelector('.gallery-container');
    const img = document.getElementById('modal-img');
    if (!container || !img || container.dataset.zoomInitialized === 'true') return;
    container.dataset.zoomInitialized = 'true';
    img.draggable = false;

    const pointers = new Map();
    let scale = 1;
    let translateX = 0;
    let translateY = 0;
    let panStart = null;
    let pinchStart = null;
    let tapStart = null;

    const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
    const clampTranslation = () => {
        const maxX = Math.max(0, (img.offsetWidth * scale - container.clientWidth) / 2);
        const maxY = Math.max(0, (img.offsetHeight * scale - container.clientHeight) / 2);
        translateX = clamp(translateX, -maxX, maxX);
        translateY = clamp(translateY, -maxY, maxY);
    };
    const applyTransform = () => {
        clampTranslation();
        container.classList.toggle('is-zoomed', scale > 1.01);
        img.style.transform = `translate3d(${translateX}px, ${translateY}px, 0) scale(${scale})`;
    };
    galleryZoomReset = () => {
        scale = 1;
        translateX = 0;
        translateY = 0;
        pointers.clear();
        panStart = null;
        pinchStart = null;
        tapStart = null;
        container.classList.remove('is-zoomed', 'is-panning');
        img.style.transform = 'translate3d(0, 0, 0) scale(1)';
        img.style.transformOrigin = 'center center';
    };
    const pointFromEvent = event => {
        const rect = container.getBoundingClientRect();
        return {
            x: event.clientX - rect.left - rect.width / 2,
            y: event.clientY - rect.top - rect.height / 2
        };
    };
    const zoomAtPoint = (nextScale, point) => {
        const boundedScale = clamp(nextScale, 1, 4);
        if (boundedScale === 1) {
            scale = 1;
            translateX = 0;
            translateY = 0;
        } else {
            const ratio = boundedScale / scale;
            translateX = point.x - (point.x - translateX) * ratio;
            translateY = point.y - (point.y - translateY) * ratio;
            scale = boundedScale;
        }
        applyTransform();
    };
    const finishPointer = (event, allowTapZoom) => {
        if (!pointers.has(event.pointerId)) return;
        pointers.delete(event.pointerId);
        if (pointers.size === 1) {
            const [pointerId, point] = Array.from(pointers.entries())[0];
            panStart = {pointerId, x: point.x, y: point.y, translateX, translateY};
            pinchStart = null;
            tapStart = null;
            return;
        }
        if (pointers.size > 1) return;
        if (
            allowTapZoom
            && tapStart
            && tapStart.pointerId === event.pointerId
            && !tapStart.moved
        ) {
            if (scale <= 1.01) zoomAtPoint(2, pointFromEvent(event));
            else zoomAtPoint(1, {x: 0, y: 0});
        }
        panStart = null;
        pinchStart = null;
        tapStart = null;
        container.classList.remove('is-panning');
    };

    container.addEventListener('pointerdown', event => {
        if (img.style.display === 'none' || event.target.closest('button')) return;
        event.preventDefault();
        container.setPointerCapture(event.pointerId);
        pointers.set(event.pointerId, {x: event.clientX, y: event.clientY});
        if (pointers.size === 1) {
            panStart = {
                pointerId: event.pointerId,
                x: event.clientX,
                y: event.clientY,
                translateX,
                translateY
            };
            tapStart = {pointerId: event.pointerId, moved: false};
        } else if (pointers.size === 2) {
            tapStart = null;
            const points = Array.from(pointers.values());
            const dx = points[1].x - points[0].x;
            const dy = points[1].y - points[0].y;
            const rect = container.getBoundingClientRect();
            pinchStart = {
                distance: Math.hypot(dx, dy),
                scale,
                translateX,
                translateY,
                midpointX: (points[0].x + points[1].x) / 2 - rect.left - rect.width / 2,
                midpointY: (points[0].y + points[1].y) / 2 - rect.top - rect.height / 2
            };
        }
    });

    container.addEventListener('pointermove', event => {
        if (!pointers.has(event.pointerId)) return;
        pointers.set(event.pointerId, {x: event.clientX, y: event.clientY});
        if (pointers.size >= 2 && pinchStart) {
            const points = Array.from(pointers.values());
            const dx = points[1].x - points[0].x;
            const dy = points[1].y - points[0].y;
            const rect = container.getBoundingClientRect();
            const midpointX = (points[0].x + points[1].x) / 2 - rect.left - rect.width / 2;
            const midpointY = (points[0].y + points[1].y) / 2 - rect.top - rect.height / 2;
            const distance = Math.hypot(dx, dy);
            const nextScale = clamp(pinchStart.scale * distance / Math.max(1, pinchStart.distance), 1, 4);
            const ratio = nextScale / pinchStart.scale;
            scale = nextScale;
            translateX = midpointX - (pinchStart.midpointX - pinchStart.translateX) * ratio;
            translateY = midpointY - (pinchStart.midpointY - pinchStart.translateY) * ratio;
            container.classList.add('is-panning');
            applyTransform();
            return;
        }
        if (pointers.size !== 1 || !panStart || panStart.pointerId !== event.pointerId) return;
        const deltaX = event.clientX - panStart.x;
        const deltaY = event.clientY - panStart.y;
        if (Math.hypot(deltaX, deltaY) > 6 && tapStart) tapStart.moved = true;
        if (scale <= 1.01 || Math.hypot(deltaX, deltaY) <= 6) return;
        translateX = panStart.translateX + deltaX;
        translateY = panStart.translateY + deltaY;
        container.classList.add('is-panning');
        applyTransform();
    });

    container.addEventListener('pointerup', event => finishPointer(event, true));
    container.addEventListener('pointercancel', event => finishPointer(event, false));
    container.addEventListener('wheel', event => {
        if (img.style.display === 'none') return;
        event.preventDefault();
        const point = pointFromEvent(event);
        zoomAtPoint(scale * (event.deltaY < 0 ? 1.15 : 1 / 1.15), point);
    }, {passive: false});
    img.addEventListener('dragstart', event => event.preventDefault());
}

// --- دالة تكبير الشاشة (Fullscreen) ---
function toggleFullscreen() {
    const container = document.querySelector('.gallery-container');
    if (!document.fullscreenElement) {
        if (container.requestFullscreen) container.requestFullscreen();
        else if (container.webkitRequestFullscreen) container.webkitRequestFullscreen(); // Safari
    } else {
        if (document.exitFullscreen) document.exitFullscreen();
    }
}

// تغيير الأيقونة عند الدخول/الخروج من وضع ملء الشاشة
document.addEventListener('fullscreenchange', () => {
    const icon = document.querySelector('.fullscreen-btn i');
    if (document.fullscreenElement) {
        icon.classList.replace('fa-expand', 'fa-compress');
    } else {
        icon.classList.replace('fa-compress', 'fa-expand');
    }
});

// --- وظائف عرض المنتجات ببياناتها الجديدة ---
function renderProducts(items) {
    const grid = document.getElementById('products-grid');
    if(!grid) return;

    const resultsCount = document.getElementById('store-results-count');
    if (resultsCount) resultsCount.textContent = `${items.length} من ${products.length} منتج`;

    if(items.length === 0) {
        const hasSearch = Boolean(currentProductSearch);
        grid.innerHTML = `
            <div class="store-empty-state">
                <i class="fas ${hasSearch ? 'fa-search' : 'fa-box-open'}" aria-hidden="true"></i>
                <h3>${hasSearch ? 'لم نعثر على منتجات مطابقة' : 'لا توجد منتجات في هذا القسم حالياً'}</h3>
                <p>${hasSearch ? 'جرّب كلمة بحث أخرى أو امسح البحث لعرض المنتجات.' : 'اختر قسماً آخر لمتابعة التصفح.'}</p>
                ${hasSearch
                    ? '<button type="button" class="store-empty-action" onclick="clearProductSearch()">مسح البحث</button>'
                    : '<button type="button" class="store-empty-action" data-show-all-products>عرض كل المنتجات</button>'}
            </div>`;
        const showAllButton = grid.querySelector('[data-show-all-products]');
        if (showAllButton) showAllButton.addEventListener('click', () => filterByCategory('الكل'));
        return;
    }

    const existingProductIds = new Set(
        Array.from(grid.querySelectorAll('.product-card[data-product-id]'), card => card.dataset.productId)
    );
    grid.innerHTML = items.map((p, index) => {
        const animateEntrance = storeEntrancePending || !existingProductIds.has(String(p.id));
        return createProductCard(p, index, animateEntrance);
    }).join('');
    storeEntrancePending = false;
}

function parseOfferDate(value, isEndDate) {
    if (value === null || value === undefined || String(value).trim() === '') return NaN;
    const raw = String(value).trim();
    const excelSerial = Number(raw);
    if (Number.isFinite(excelSerial) && excelSerial > 0) {
        const excelDate = new Date(Date.UTC(1899, 11, 30) + excelSerial * 86400000);
        const hasTime = excelSerial % 1 !== 0;
        return new Date(
            excelDate.getUTCFullYear(),
            excelDate.getUTCMonth(),
            excelDate.getUTCDate(),
            hasTime ? excelDate.getUTCHours() : (isEndDate ? 23 : 0),
            hasTime ? excelDate.getUTCMinutes() : (isEndDate ? 59 : 0),
            hasTime ? excelDate.getUTCSeconds() : (isEndDate ? 59 : 0),
            hasTime ? excelDate.getUTCMilliseconds() : 0
        ).getTime();
    }

    const isoDate = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
    if (isoDate) {
        const [, year, month, day, hour, minute, second] = isoDate;
        const hasTime = hour !== undefined;
        return new Date(
            Number(year),
            Number(month) - 1,
            Number(day),
            hasTime ? Number(hour) : (isEndDate ? 23 : 0),
            hasTime ? Number(minute) : (isEndDate ? 59 : 0),
            hasTime ? Number(second || 0) : (isEndDate ? 59 : 0)
        ).getTime();
    }

    const arabicMonthNames = {
        'يناير': 0, 'فبراير': 1, 'مارس': 2, 'أبريل': 3, 'ابريل': 3,
        'مايو': 4, 'يونيو': 5, 'يوليو': 6, 'أغسطس': 7, 'اغسطس': 7,
        'سبتمبر': 8, 'أكتوبر': 9, 'اكتوبر': 9, 'نوفمبر': 10, 'ديسمبر': 11
    };
    const arabicDate = raw.match(/^(\d{1,2})[-/\s]+([\u0600-\u06ff]+)(?:[-/\s]+(\d{4}))?$/);
    if (arabicDate && Object.prototype.hasOwnProperty.call(arabicMonthNames, arabicDate[2])) {
        const month = arabicMonthNames[arabicDate[2]];
        return new Date(
            Number(arabicDate[3] || new Date().getFullYear()),
            month,
            Number(arabicDate[1]),
            isEndDate ? 23 : 0,
            isEndDate ? 59 : 0,
            isEndDate ? 59 : 0
        ).getTime();
    }

    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) ? parsed : NaN;
}

function isProductOfferActive(product, now = Date.now()) {
    const end = parseOfferDate(product.offerEnds, true);
    const start = product.offerStarts ? parseOfferDate(product.offerStarts, false) : NaN;
    return Number.isFinite(end) && end > now && (!product.offerStarts || (Number.isFinite(start) && start <= now));
}

function renderProductRating(product) {
    const rating = Math.max(0, Math.min(5, Number(product.rating) || 0));
    if (!rating) return '';
    const starCount = Math.round(rating * 2);
    let stars = '';
    for (let i = 1; i <= 5; i++) {
        const icon = starCount >= i * 2 ? 'fa-star' : (starCount === i * 2 - 1 ? 'fa-star-half-alt' : 'far fa-star');
        stars += `<i class="${icon.startsWith('far') ? icon : `fas ${icon}`}" aria-hidden="true"></i>`;
    }
    const reviewCount = Number(product.reviewCount) || 0;
    const ratingText = Number.isInteger(rating) ? String(rating) : rating.toFixed(1);
    return `<span class="product-rating" role="img" aria-label="التقييم ${ratingText} من 5${reviewCount > 0 ? ` من ${reviewCount} تقييم` : ''}"><span class="rating-stars">${stars}</span><span class="rating-value">${ratingText}</span>${reviewCount > 0 ? `<span class="rating-count">(${reviewCount})</span>` : ''}</span>`;
}

function getProductAvailabilityText(stock) {
    if (stock === 'out') return 'غير متوفر حالياً ❌';
    const quantity = Number(stock);
    return Number.isFinite(quantity) && quantity > 0
        ? `متوفر (الكمية: ${quantity}) ✅`
        : 'متوفر ✅';
}

// فتح/إغلاق بيانات الصنف عند الضغط على الصورة
function toggleProductInfo(element) {
    const card = element.closest('.product-card');
    const isAlreadyOpen = card.classList.contains('show-info');
    hideAllInfos(); // إغلاق أي بيانات أخرى مفتوحة
    if(!isAlreadyOpen) card.classList.add('show-info');
}

function hideAllInfos() {
    document.querySelectorAll('.product-card').forEach(c => c.classList.remove('show-info'));
}

// --- وظائف الأقسام ---
function normalizeStoreCategory(value) {
    return String(value == null ? '' : value).trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

function getStoreImageSource(source) {
    const imagePath = String(source == null ? '' : source).trim().replace(/\\/g, '/');
    if (!imagePath || /^(?:https?:|data:|blob:|\/\/)/i.test(imagePath)) return imagePath;

    try {
        const imageUrl = new URL(imagePath, document.baseURI);
        if (imageUrl.origin !== window.location.origin) return imagePath;
        imageUrl.searchParams.set('v', localStorage.getItem('storeDataVersion') || '1');
        return imageUrl.href;
    } catch (error) {
        console.warn('تعذر تجهيز مسار صورة المتجر:', imagePath, error);
        return imagePath;
    }
}

function getDriveImageSettings() {
    let settings = {};
    try {
        settings = JSON.parse(localStorage.getItem('storeSettings')) || {};
    } catch (error) {
        console.warn('تعذر قراءة إعدادات صور Google Drive:', error);
    }
    return {
        folderId: String(settings.drive_folder_id || DEFAULT_DRIVE_IMAGE_FOLDER_ID).trim(),
        apiKey: String(settings.drive_api_key || '').trim()
    };
}

function normalizeDriveImageName(name) {
    return String(name || '').trim().replace(/\\/g, '/').split('/').pop().toLocaleLowerCase();
}

function loadCachedDriveImageIndex(folderId) {
    if (driveImageCacheFolderId === folderId) return;
    driveImageCacheFolderId = folderId;
    driveImageIdsByName = new Map();
    try {
        const cached = JSON.parse(localStorage.getItem(DRIVE_IMAGE_CACHE_KEY) || 'null');
        if (!cached || cached.folderId !== folderId || !cached.files) return;
        driveImageIdsByName = new Map(Object.entries(cached.files));
    } catch (error) {
        console.warn('تعذر قراءة فهرس صور Google Drive المحفوظ:', error);
    }
}

async function loadDriveImageIndex() {
    const settings = getDriveImageSettings();
    loadCachedDriveImageIndex(settings.folderId);
    if (!settings.apiKey) return false;
    if (driveImageIndexPromise) return driveImageIndexPromise;

    const cached = (() => {
        try {
            return JSON.parse(localStorage.getItem(DRIVE_IMAGE_CACHE_KEY) || 'null');
        } catch (error) {
            console.warn('تعذر قراءة وقت تحديث فهرس صور Google Drive:', error);
            return null;
        }
    })();
    const cacheIsFresh = cached && cached.folderId === settings.folderId
        && Date.now() - Number(cached.fetchedAt) < 15 * 60 * 1000;
    if (cacheIsFresh) return true;
    if (!/^[A-Za-z0-9_-]+$/.test(settings.folderId)) {
        console.warn('معرّف مجلد صور Google Drive غير صالح.');
        return driveImageIdsByName.size > 0;
    }

    driveImageIndexPromise = (async () => {
        const files = [];
        let pageToken = '';
        do {
            const url = new URL('https://www.googleapis.com/drive/v3/files');
            url.searchParams.set('q', `'${settings.folderId}' in parents and trashed = false`);
            url.searchParams.set('key', settings.apiKey);
            url.searchParams.set('fields', 'nextPageToken,files(id,name,mimeType)');
            url.searchParams.set('pageSize', '1000');
            if (pageToken) url.searchParams.set('pageToken', pageToken);

            const response = await fetch(url.href);
            if (!response.ok) {
                console.warn(`تعذر قراءة صور Google Drive (HTTP ${response.status}).`);
                return driveImageIdsByName.size > 0;
            }
            const page = await response.json();
            if (!Array.isArray(page.files)) {
                console.warn('استجابة Google Drive لا تحتوي على قائمة صور صالحة.');
                return driveImageIdsByName.size > 0;
            }
            files.push(...page.files.filter(file => file && file.id && file.name && String(file.mimeType || '').startsWith('image/')));
            pageToken = page.nextPageToken || '';
        } while (pageToken);

        const imageIds = {};
        const duplicateNames = new Set();
        files.forEach(file => {
            const name = normalizeDriveImageName(file.name);
            if (!name || duplicateNames.has(name)) return;
            if (imageIds[name]) {
                delete imageIds[name];
                duplicateNames.add(name);
                return;
            }
            imageIds[name] = file.id;
        });
        if (duplicateNames.size) {
            console.warn('توجد أسماء صور مكررة داخل مجلد Google Drive؛ غيّر أسماء الملفات المكررة:', [...duplicateNames]);
        }

        driveImageIdsByName = new Map(Object.entries(imageIds));
        const index = {
            folderId: settings.folderId,
            fetchedAt: Date.now(),
            files: imageIds
        };
        try {
            localStorage.setItem(DRIVE_IMAGE_CACHE_KEY, JSON.stringify(index));
        } catch (error) {
            console.warn('تعذر حفظ فهرس صور Google Drive على هذا الجهاز:', error);
        }
        return true;
    })().catch(error => {
        console.warn('تعذر تحميل فهرس صور Google Drive؛ سيُستخدم الفهرس المحفوظ إن وجد.', error);
        return driveImageIdsByName.size > 0;
    }).finally(() => {
        driveImageIndexPromise = null;
    });
    return driveImageIndexPromise;
}

function getGoogleDriveImageUrl(fileId) {
    return `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w1200`;
}

function getGoogleDriveFileId(source) {
    try {
        const url = new URL(source);
        const host = url.hostname.toLowerCase();
        if (host !== 'drive.google.com' && host !== 'www.drive.google.com') return '';
        const pathMatch = url.pathname.match(/\/file\/d\/([^/]+)/);
        return pathMatch ? decodeURIComponent(pathMatch[1]) : (url.searchParams.get('id') || '');
    } catch {
        return '';
    }
}

function getProductImageSource(source) {
    const imagePath = String(source == null ? '' : source).trim();
    if (!imagePath) return '';
    const driveFileId = getGoogleDriveFileId(imagePath);
    if (driveFileId) return getGoogleDriveImageUrl(driveFileId);
    if (/^(?:https?:|data:|blob:|\/\/)/i.test(imagePath)) return getStoreImageSource(imagePath);

    const normalizedPath = imagePath.replace(/\\/g, '/');
    if (!normalizedPath.includes('/')) {
        const settings = getDriveImageSettings();
        loadCachedDriveImageIndex(settings.folderId);
        const fileId = driveImageIdsByName.get(normalizeDriveImageName(normalizedPath));
        if (fileId) return getGoogleDriveImageUrl(fileId);
    }
    return getStoreImageSource(imagePath);
}

function renderCategories() {
    const catContainer = document.getElementById('product-cats');
    if(!catContainer) return;
    let rawCats = JSON.parse(localStorage.getItem('storeCategories')) || [];
    const categoryImageSettings = JSON.parse(localStorage.getItem('storeCategoryImages')) || {};
    
    // تحويل البيانات القديمة (نصوص) إلى كائنات لضمان التوافق
    let categoriesFromStorage = (rawCats.length > 0 && typeof rawCats[0] === 'string') 
        ? rawCats.map(c => ({ name: c, icon: 'fas fa-tag' })) 
        : rawCats;

    // تظل الأقسام الخاصة مثبتة بالأول، لكن مسارات صورها تأتي من ورقة Categories.
    const categories = [
        {name: 'الكل', icon: 'fas fa-layer-group', image: categoryImageSettings.all || 'images/default.svg'},
        {name: 'offers', label: 'تخفيضات 🔥', icon: 'fas fa-fire', image: categoryImageSettings.offers || 'images/offers.svg'},
        ...categoriesFromStorage.filter(c => !isPinnedStoreCategory(c.name))
    ];
    const activeOffersCount = getDiscountedProducts().length;
    
    catContainer.innerHTML = categories.map((cat, index) => {
        const isOffers = cat.name === 'offers';
        const count = isOffers
            ? activeOffersCount
            : cat.name === 'الكل'
                ? products.length
                : products.filter(product => normalizeStoreCategory(product.category) === normalizeStoreCategory(cat.name)).length;
        const label = cat.label || (cat.name === 'الكل' ? 'كل الأصناف' : cat.name);
        const image = getStoreImageSource(getCategoryImageSource(cat.image, cat.icon));
        return `
        <button type="button" class="cat-btn ${isOffers ? 'cat-btn-offer' : ''} ${currentCategory === cat.name ? 'active' : ''} ${storeEntrancePending ? 'store-entrance' : ''}" 
                ${storeEntrancePending ? `style="--entrance-index:${Math.min(index, 9)}"` : ''}
                aria-pressed="${currentCategory === cat.name}"
                data-category="${escapeAcademyHtml(cat.name)}"
                aria-label="${escapeAcademyHtml(label)}">
            <img class="category-image" src="${escapeAcademyHtml(image)}" alt="" loading="lazy" onerror="this.onerror=null;this.src='images/default.svg'">
            <span class="cat-label">${escapeAcademyHtml(label)}</span>
            <span class="cat-count">${count.toLocaleString('ar-EG')}</span>
        </button>`;
    }).join('');
    if (catContainer.dataset.clickHandler !== 'true') {
        catContainer.dataset.clickHandler = 'true';
        catContainer.addEventListener('click', event => {
            const button = event.target.closest('[data-category]');
            if (!button || !catContainer.contains(button)) return;
            filterByCategory(button.dataset.category);
            animateStoreCatalogHeading();
            const catalog = document.getElementById('store-catalog');
            if (catalog) {
                const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
                catalog.scrollIntoView({behavior, block: 'start'});
            }
        });
    }
}

function isPinnedStoreCategory(name) {
    const normalizedName = String(name || '').trim().toLowerCase();
    return ['الكل', 'كل الأصناف', 'كل الأقسام', 'all', 'offers', 'التخفيضات', 'تخفيضات'].includes(normalizedName);
}

function getCategoryImageSource(image, icon = '') {
    let path = String(image || '').trim().replace(/\\/g, '/').replace(/^(?:\.\/)+/, '');
    if (!path) {
        const iconName = String(icon).toLowerCase();
        if (iconName.includes('desktop')) path = 'images/computer.svg';
        else if (iconName.includes('mobile')) path = 'images/mobile.svg';
        else if (iconName.includes('print')) path = 'images/printer.svg';
        else if (iconName.includes('camera')) path = 'images/camera.svg';
        else if (iconName.includes('paperclip')) path = 'images/stationery.svg';
        else if (iconName.includes('battery')) path = 'images/accessories.svg';
        else if (iconName.includes('plug')) path = 'images/electronics.svg';
        else path = 'images/default.svg';
    }
    if (/^(?:[a-z]+:|\/)/i.test(path) || path.split('/').includes('..')) {
        return 'images/default.svg';
    }
    if (!path.includes('/')) path = `images/${path}`;
    return path.split('/').map(encodeURIComponent).join('/');
}

function isProductDiscounted(product) {
    const oldPrice = Number(product.originalPrice || product.oldPrice);
    const currentPrice = Number(product.price);
    return Number.isFinite(oldPrice) && Number.isFinite(currentPrice) && oldPrice > currentPrice;
}

function getOffersCampaignEndTime() {
    const settings = JSON.parse(localStorage.getItem('storeSettings')) || {};
    return parseOfferDate(settings.offers_end_date, true);
}

function isOffersCampaignActive(now = Date.now()) {
    const end = getOffersCampaignEndTime();
    return !Number.isFinite(end) || end > now;
}

function getDiscountedProducts() {
    const now = Date.now();
    const campaignEnd = getOffersCampaignEndTime();
    if (Number.isFinite(campaignEnd) && campaignEnd <= now) return [];
    return products.filter(product => {
        if (product.stock === 'out' || !isProductDiscounted(product)) return false;
        const hasOfferDates = Boolean(product.offerStarts || product.offerEnds);
        return !hasOfferDates || isProductOfferActive(product, now);
    });
}

function getMovingOfferProducts() {
    if (!isOffersCampaignActive()) return [];
    return products.filter(product => {
        if (product.stock === 'out' || product.showInOffers === false) return false;
        if (product.showInOffers === true) return true;
        const hasOfferDates = Boolean(product.offerStarts || product.offerEnds);
        return isProductDiscounted(product) && (!hasOfferDates || isProductOfferActive(product));
    });
}

function setupOffersCarousel() {
    const viewport = document.getElementById('offers-products-viewport');
    const track = document.getElementById('offers-products-track');
    if (!viewport || !track || viewport.dataset.dragHandler === 'true') return;
    viewport.dataset.dragHandler = 'true';

    let dragState = null;
    let suppressClickUntil = 0;
    viewport.addEventListener('pointerdown', event => {
        if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
        const animation = track.getAnimations()[0];
        const firstGroup = track.firstElementChild;
        if (!animation || !firstGroup || !track.children[1]) return;
        const groupWidth = track.scrollWidth / 2;
        const durationMs = parseFloat(getComputedStyle(track).animationDuration) * 1000;
        if (!groupWidth || !Number.isFinite(durationMs) || durationMs <= 0) return;
        animation.pause();
        dragState = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startTime: Number(animation.currentTime) || 0,
            groupWidth,
            durationMs,
            animation,
            moved: false
        };
        viewport.classList.add('is-dragging');
        viewport.setPointerCapture(event.pointerId);
    });
    viewport.addEventListener('pointermove', event => {
        if (!dragState || dragState.pointerId !== event.pointerId) return;
        const distance = event.clientX - dragState.startX;
        if (Math.abs(distance) > 5) dragState.moved = true;
        if (!dragState.moved) return;
        const cycleTime = ((dragState.startTime + distance * dragState.durationMs / dragState.groupWidth) % dragState.durationMs + dragState.durationMs) % dragState.durationMs;
        dragState.animation.currentTime = cycleTime;
    });
    const finishDrag = event => {
        if (!dragState || (event && dragState.pointerId !== event.pointerId)) return;
        const state = dragState;
        dragState = null;
        viewport.classList.remove('is-dragging');
        if (state.moved) suppressClickUntil = performance.now() + 350;
        state.animation.play();
    };
    viewport.addEventListener('pointerup', finishDrag);
    viewport.addEventListener('pointercancel', finishDrag);
    viewport.addEventListener('lostpointercapture', finishDrag);
    viewport.addEventListener('click', event => {
        if (performance.now() >= suppressClickUntil) return;
        event.preventDefault();
        event.stopImmediatePropagation();
    }, true);
    window.addEventListener('resize', () => requestAnimationFrame(updateOffersTrackGeometry), {passive: true});
}

function updateOffersTrackGeometry() {
    const viewport = document.getElementById('offers-products-viewport');
    const track = document.getElementById('offers-products-track');
    const firstStoreCard = document.querySelector('#products-grid .product-card');
    const firstGroup = track && track.firstElementChild;
    if (!viewport || !track || !firstGroup || !firstStoreCard) return;

    const revision = ++offersLayoutRevision;
    track.style.setProperty('--offer-card-width', `${firstStoreCard.offsetWidth}px`);
    while (track.children.length > 1) track.lastElementChild.remove();
    track.style.removeProperty('--offers-duration');

    requestAnimationFrame(() => {
        if (revision !== offersLayoutRevision || !track.isConnected) return;
        const groupWidth = firstGroup.getBoundingClientRect().width;
        if (!groupWidth) return;
        const copiesPerCycle = Math.max(1, Math.ceil(viewport.clientWidth / groupWidth));
        const cycleCount = copiesPerCycle * 2;
        for (let index = 1; index < cycleCount; index++) {
            const copy = firstGroup.cloneNode(true);
            copy.setAttribute('aria-hidden', 'true');
            copy.querySelectorAll('button').forEach(button => button.tabIndex = -1);
            track.appendChild(copy);
        }
        track.style.setProperty('--offers-duration', `${Math.max(1, groupWidth * copiesPerCycle / 50)}s`);
    });
}

function updateOffersCampaignCountdown() {
    const endTime = getOffersCampaignEndTime();
    const widgets = document.querySelectorAll('[data-offers-deadline]');
    if (!Number.isFinite(endTime)) {
        offersCampaignEndTime = NaN;
        offersCampaignExpired = false;
        widgets.forEach(widget => {
            widget.hidden = true;
        });
        return false;
    }

    if (endTime !== offersCampaignEndTime) {
        offersCampaignEndTime = endTime;
        offersCampaignExpired = false;
    }

    const now = Date.now();
    const remaining = endTime - now;
    const expired = remaining <= 0;
    const newlyExpired = expired && !offersCampaignExpired;
    offersCampaignExpired = expired;

    widgets.forEach(widget => {
        const isStoreCatalogWidget = Boolean(widget.closest('#store-catalog'));
        widget.hidden = isStoreCatalogWidget && currentCategory !== 'offers';

        const units = widget.querySelector('[data-offers-units]');
        const expiredMessage = widget.querySelector('[data-offers-expired]');
        if (units) units.hidden = expired;
        if (expiredMessage) expiredMessage.hidden = !expired;
        if (expired) return;

        const totalSeconds = Math.floor(remaining / 1000);
        const values = {
            days: Math.floor(totalSeconds / 86400),
            hours: Math.floor((totalSeconds % 86400) / 3600),
            minutes: Math.floor((totalSeconds % 3600) / 60),
            seconds: totalSeconds % 60
        };
        Object.entries(values).forEach(([unit, value]) => {
            const element = widget.querySelector(`[data-offers-unit="${unit}"]`);
            if (!element) return;
            const displayValue = value.toLocaleString('ar-EG', {
                minimumIntegerDigits: unit === 'days' ? 1 : 2,
                useGrouping: false
            });
            if (element.textContent === displayValue) return;
            element.textContent = displayValue;
            element.classList.remove('is-ticking');
            void element.offsetWidth;
            element.classList.add('is-ticking');
        });
    });
    return newlyExpired;
}

function renderOffersCatalog() {
    const section = document.getElementById('offers-catalog');
    const count = document.getElementById('offers-results-count');
    const track = document.getElementById('offers-products-track');
    if (!section || !track) return;

    updateOffersCampaignCountdown();
    const movingOfferProducts = getMovingOfferProducts();
    section.hidden = movingOfferProducts.length === 0;
    if (count) count.textContent = `${movingOfferProducts.length.toLocaleString('ar-EG')} منتج`;
    if (!movingOfferProducts.length) {
        track.replaceChildren();
        return;
    }

    const existingProductIds = new Set(
        Array.from(track.querySelectorAll('.product-card[data-product-id]'), card => card.dataset.productId)
    );
    track.innerHTML = `<div class="offers-products-group">${movingOfferProducts.map((product, index) => {
        const animateEntrance = !existingProductIds.has(String(product.id));
        return createProductCard(product, index, animateEntrance);
    }).join('')}</div>`;
    requestAnimationFrame(updateOffersTrackGeometry);
}

function getProductCartQuantity(productId) {
    const item = cart.find(entry => String(entry.id) === String(productId));
    return item ? Number(item.qty) || 0 : 0;
}

function updateProductCartQuantity(productId) {
    const quantity = getProductCartQuantity(productId);
    document.querySelectorAll('.product-cart-overlay').forEach(button => {
        if (button.dataset.productId !== String(productId)) return;
        const badge = button.querySelector('.product-cart-quantity');
        if (!badge) return;
        badge.textContent = quantity || '';
        badge.classList.toggle('is-empty', quantity === 0);
    });
}

function showStoreToast(message) {
    const toast = document.getElementById('store-toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('is-visible');
    window.clearTimeout(storeToastTimer);
    storeToastTimer = window.setTimeout(() => toast.classList.remove('is-visible'), 2200);
}

function filterByCategory(cat) {
    currentCategory = cat;
    storeEntrancePending = true;
    renderCategories(); // لتحديث اللون النشط
    applyProductFilters();
    updateStoreCatalogHeading();
}

function animateStoreCatalogHeading() {
    const heading = document.querySelector('#store-catalog .store-catalog-heading');
    if (!heading || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    heading.classList.remove('store-heading-reveal');
    window.requestAnimationFrame(() => {
        heading.classList.add('store-heading-reveal');
        window.clearTimeout(storeHeadingRevealTimer);
        storeHeadingRevealTimer = window.setTimeout(() => {
            heading.classList.remove('store-heading-reveal');
            storeHeadingRevealTimer = null;
        }, 600);
    });
}

function updateStoreCatalogHeading() {
    const title = document.getElementById('store-catalog-title');
    if (title) title.textContent = currentCategory === 'offers' ? 'كل التخفيضات 🔥' : 'منتجات المتجر';
    updateOffersCampaignCountdown();
}

function normalizeSearchText(value) {
    return String(value || '')
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
        .replace(/[أإآٱ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ة/g, 'ه')
        .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 1632))
        .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 1776))
        .replace(/\s+/g, ' ')
        .trim();
}

function getProductSearchText(product) {
    const values = [
        product.name, product.category, product.description, product.desc,
        product.status, product.specs, product.tags
    ];
    return normalizeSearchText(values.flatMap(value => Array.isArray(value) ? value : [value]).join(' '));
}

function applyProductFilters() {
    let filtered = currentCategory === 'الكل'
        ? [...products]
        : currentCategory === 'offers'
            ? getDiscountedProducts()
            : products.filter(product => normalizeStoreCategory(product.category) === normalizeStoreCategory(currentCategory));

    if (currentProductSearch) {
        const query = normalizeSearchText(currentProductSearch);
        filtered = filtered.filter(product => getProductSearchText(product).includes(query));
    }
    if (currentSort === 'price_low') filtered.sort((a, b) => Number(a.price) - Number(b.price));
    else if (currentSort === 'price_high') filtered.sort((a, b) => Number(b.price) - Number(a.price));

    const clearButton = document.getElementById('search-clear-btn');
    if (clearButton) clearButton.hidden = !currentProductSearch;
    renderProducts(filtered);
}

// --- وظائف المفضلة (Wishlist) ---
function toggleWishlist(productId, event) {
    event.stopPropagation();
    let wishlist = JSON.parse(localStorage.getItem('MASHILY_WISHLIST')) || [];
    const product = products.find(p => p.id === productId);
    
    if (!product) return;
    
    const index = wishlist.findIndex(item => item.id === productId);
    
    if (index > -1) {
        // حذف من المفضلة
        wishlist.splice(index, 1);
        event.target.closest('.wishlist-btn').classList.remove('active');
    } else {
        // إضافة للمفضلة
        wishlist.push({
            id: product.id,
            name: product.name,
            price: product.price,
            image: product.image,
            addedAt: new Date().toISOString()
        });
        event.target.closest('.wishlist-btn').classList.add('active');
    }
    
    localStorage.setItem('MASHILY_WISHLIST', JSON.stringify(wishlist));
    updateWishlistBadge();
}

function updateWishlistBadge() {
    const wishlist = JSON.parse(localStorage.getItem('MASHILY_WISHLIST')) || [];
    const badge = document.getElementById('wishlist-badge');
    if (badge) {
        badge.textContent = wishlist.length;
        badge.style.display = wishlist.length > 0 ? 'block' : 'none';
    }
}

function showWishlist() {
    const wishlist = JSON.parse(localStorage.getItem('MASHILY_WISHLIST')) || [];
    const container = document.getElementById('wishlist-items');
    const sidebar = document.getElementById('wishlist-sidebar');
    const overlay = document.getElementById('overlay');
    
    if (wishlist.length === 0) {
        container.innerHTML = '<div style="text-align:center; padding:30px; color:#999;">لا توجد عناصر مفضلة حالياً</div>';
    } else {
        container.innerHTML = wishlist.map((item, index) => `
            <div style="background:var(--card-bg); padding:10px; border-radius:8px; margin-bottom:10px; display:flex; gap:10px; align-items:center; border:1px solid var(--border);">
                <img src="${item.image}" alt="${item.name}" style="width:60px; height:60px; object-fit:contain; border-radius:6px; background:white; padding:5px;">
                <div style="flex:1;">
                    <h5 style="margin:0 0 3px 0; font-size:0.85rem; color:var(--text);">${item.name}</h5>
                    <div style="color:var(--primary); font-weight:bold; font-size:0.9rem; margin-bottom:5px;">${item.price} ${getCurrencyLabel()}</div>
                    <div style="display:flex; gap:5px;">
                        <button onclick="addToCart(${item.id}); showWishlist();" style="background:var(--primary); color:white; border:none; padding:4px 8px; border-radius:4px; font-size:0.7rem; cursor:pointer; flex:1;">إضافة للسلة</button>
                        <button onclick="removeFromWishlist(${item.id}); showWishlist();" style="background:#e74c3c; color:white; border:none; padding:4px 8px; border-radius:4px; font-size:0.7rem; cursor:pointer;">حذف</button>
                    </div>
                </div>
            </div>
        `).join('');
    }
    
    sidebar.classList.add('active');
    overlay.classList.add('active');
    syncCartNavState();
}

function closeWishlist() {
    const sidebar = document.getElementById('wishlist-sidebar');
    const overlay = document.getElementById('overlay');
    sidebar.classList.remove('active');
    overlay.classList.remove('active');
    syncCartNavState();
}

function removeFromWishlist(productId) {
    let wishlist = JSON.parse(localStorage.getItem('MASHILY_WISHLIST')) || [];
    wishlist = wishlist.filter(item => item.id !== productId);
    localStorage.setItem('MASHILY_WISHLIST', JSON.stringify(wishlist));
    updateWishlistBadge();
    renderProducts(products);
}

// --- وظائف السلة ---
function addToCart(id, quantity = 1, clickEvent = null, openCartAfterAdd = false) {
    if (clickEvent) {
        clickEvent.preventDefault();
        clickEvent.stopPropagation();
    }
    const p = products.find(x => String(x.id) === String(id));
    if (!p) return;
    pulseProductCard(p.id, 'added');
    const amount = Math.max(1, Math.floor(Number(quantity) || 1));
    const item = cart.find(x => String(x.id) === String(id));
    if(item) item.qty = (Number(item.qty) || 0) + amount;
    else cart.push({...p, qty: amount});
    updateCartUI();
    updateProductCartQuantity(p.id);
    showStoreToast(`${p.name} — تمت إضافة ${amount.toLocaleString('ar-EG')} ${amount === 1 ? 'قطعة' : 'قطع'} للسلة`);
    if (openCartAfterAdd) {
        toggleCart(true);
        scheduleCartAutoClose();
    }
}

function scheduleCartAutoClose() {
    if (cartAutoCloseTimer) window.clearTimeout(cartAutoCloseTimer);
    if (cartAutoCloseSeconds <= 0) return;
    cartAutoCloseTimer = window.setTimeout(() => {
        cartAutoCloseTimer = null;
        toggleCart(false);
    }, cartAutoCloseSeconds * 1000);
}

function cancelCartAutoClose() {
    if (!cartAutoCloseTimer) return;
    window.clearTimeout(cartAutoCloseTimer);
    cartAutoCloseTimer = null;
}

function scrollProductCategories(direction) {
    const categories = document.getElementById('product-cats');
    if (!categories) return;
    const distance = Math.max(240, Math.round(categories.clientWidth * 0.7));
    categories.scrollBy({left: -direction * distance, behavior: 'smooth'});
}

function setupProductCategoryScrolling() {
    const categories = document.getElementById('product-cats');
    if (!categories || categories.dataset.wheelScrolling === 'true') return;
    categories.dataset.wheelScrolling = 'true';
    categories.addEventListener('wheel', event => {
        if (categories.scrollWidth <= categories.clientWidth) return;
        if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
            event.preventDefault();
            categories.scrollBy({left: -event.deltaY, behavior: 'auto'});
        }
    }, {passive: false});
}

function updateCartUI() {
    localStorage.setItem('MASHILY_CART', JSON.stringify(cart));
    const badge = document.getElementById('cart-badge');
    
    let total = cart.reduce((s,i)=>s+(i.price*i.qty), 0);
    let discountAmount = 0;

    // حساب الخصم إذا وجد كوبون
    if(appliedCoupon) {
        if(appliedCoupon.type === 'percent') {
            discountAmount = total * (appliedCoupon.value / 100);
        } else {
            discountAmount = appliedCoupon.value;
        }
    }
    let finalTotal = total - discountAmount;
    if(finalTotal < 0) finalTotal = 0;

    const cartQuantity = cart.reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
    if(badge) {
        badge.textContent = '';
        badge.hidden = true;
    }
    const mobileBadge = document.getElementById('mobile-cart-badge');
    if (mobileBadge) {
        mobileBadge.textContent = '';
        mobileBadge.hidden = true;
    }
    
    // تحديث منطقة السعر
    const totalArea = document.getElementById('cart-total-area');
    if(totalArea) {
        totalArea.innerHTML = `
            ${discountAmount > 0 ? `<div style="display:flex; justify-content:space-between; font-size:0.85rem; color:#777; margin-bottom:5px;"><span>المجموع الفرعي:</span><span>${total} ${getCurrencyLabel()}</span></div>` : ''}
            ${discountAmount > 0 ? `<div style="display:flex; justify-content:space-between; font-size:0.85rem; color:#27ae60; margin-bottom:5px;"><span>خصم (${appliedCoupon.code}):</span><span>-${Math.floor(discountAmount)} ${getCurrencyLabel()}</span></div>` : ''}
            <div style="display:flex; justify-content:space-between; align-items:center; font-weight:bold; border-top:${discountAmount > 0 ? '1px solid #ddd; padding-top:5px' : 'none'}">
                <span style="color:#555; font-size:0.9rem;">الإجمالي:</span>
                <div style="color:var(--primary); font-size:1.3rem; font-weight:900;">
                    <span id="total-price">${Math.floor(finalTotal)}</span> <small style="font-size:0.8rem; color:#777;">${getCurrencyLabel()}</small>
                </div>
            </div>
        `;
    }
    
    const container = document.getElementById('cart-items');
    if(!container) return;

    const emptyCartText = getStoreSettingText('cart_empty_text', 'السلة فارغة');
    const removeItemLabel = getStoreSettingText('cart_remove_label', 'حذف');
    const currency = getCurrencyLabel();
    container.innerHTML = cart.map((item, idx) => `
        <div style="display:flex; gap:10px; background:var(--bg); padding:10px; border-radius:8px; margin-bottom:10px; border:1px solid var(--border);">
            <!-- الصورة -->
            <img src="${item.image}" style="width:60px; height:60px; object-fit:contain; background:#fff; border-radius:6px; border:1px solid var(--border);">
            
            <!-- البيانات -->
            <div style="flex:1; display:flex; flex-direction:column; justify-content:space-between;">
                <div>
                    <b style="font-size:0.85rem; color:var(--text); display:block; line-height:1.2; margin-bottom:2px;">${item.name}</b>
                    <small style="color:var(--primary); font-weight:bold; font-size:0.9rem;">${item.price} ${currency}</small>
                </div>
                
                <!-- الكمية والأزرار -->
                <div style="display:flex; align-items:center; gap:5px; margin-top:5px;">
                    <button onclick="changeQty(${idx},-1); return false;" style="width:24px; height:24px; background:var(--primary); color:white; border:none; border-radius:4px; cursor:pointer; font-weight:bold; display:flex; align-items:center; justify-content:center;">−</button>
                    <span style="min-width:20px; text-align:center; font-weight:bold; color:var(--text);">${item.qty}</span>
                    <button onclick="changeQty(${idx},1); return false;" style="width:24px; height:24px; background:var(--primary); color:white; border:none; border-radius:4px; cursor:pointer; font-weight:bold; display:flex; align-items:center; justify-content:center;">+</button>
                    <button onclick="removeFromCart(${idx}); return false;" style="margin-right:auto; background:#e74c3c; color:white; border:none; padding:4px 8px; border-radius:4px; cursor:pointer; font-size:0.75rem; font-weight:bold;">${removeItemLabel}</button>
                </div>
            </div>
        </div>
    `).join('') || `
        <div style="text-align:center; padding:40px 20px; color:var(--text-light);">
            <i class="fas fa-shopping-basket fa-3x" style="margin-bottom:10px; opacity:0.5;"></i>
            <p style="margin:10px 0 0 0; font-size:0.9rem;">${emptyCartText}</p>
        </div>
    `;
}

function changeQty(i,v){
    if (!cart[i]) return;
    cart[i].qty += v;
    if (cart[i].qty < 1) return removeFromCart(i);
    updateCartUI();
    if (document.getElementById('standalone-cart-items')) renderStandaloneCart();
}
function removeFromCart(i){ 
    cart.splice(i,1); 
    localStorage.setItem('MASHILY_CART', JSON.stringify(cart));
    updateCartUI();
    if (document.getElementById('standalone-cart-items')) renderStandaloneCart();
}
function clearCart() {
    if(cart.length === 0) return;
    if(confirm(getStoreSettingText('cart_clear_confirm', 'هل أنت متأكد من حذف جميع المنتجات من السلة؟'))) {
        cart = [];
        appliedCoupon = null; // إلغاء الكوبون عند تفريغ السلة
        const couponMessage = document.getElementById('coupon-msg');
        const couponInput = document.getElementById('coupon-input');
        if (couponMessage) couponMessage.innerText = '';
        if (couponInput) couponInput.value = '';
        updateCartUI();
        if (document.getElementById('standalone-cart-items')) renderStandaloneCart();
    }
}

function clearStandaloneCart() {
    if (!cart.length) return;
    if (!confirm(getStoreSettingText('cart_clear_confirm', 'هل أنت متأكد من حذف جميع المنتجات من السلة؟'))) return;
    cart = [];
    appliedCoupon = null;
    localStorage.setItem('MASHILY_CART', JSON.stringify(cart));
    renderStandaloneCart();
}

function toggleStandalonePayment(method, button) {
    selectedPaymentMethod = method;
    document.querySelectorAll('.standalone-payment-option').forEach(option => {
        option.classList.toggle('active', option === button);
    });
    const detail = document.getElementById('standalone-payment-detail');
    const settings = JSON.parse(localStorage.getItem('storeSettings') || '{}');
    const cashFields = document.querySelectorAll('[data-cash-field]');
    cashFields.forEach(field => field.hidden = method !== 'cash');
    if (detail) {
        if (method === 'cash') {
            detail.innerHTML = '<i class="fas fa-truck" aria-hidden="true"></i><div><strong>الدفع عند الاستلام</strong><span>تدفع للمندوب بعد مراجعة الطلب.</span></div>';
        } else if (method === 'vodafone') {
            detail.innerHTML = `<i class="fas fa-mobile-alt" aria-hidden="true"></i><div><strong>فودافون كاش</strong><span>${settings.vodafone || 'رقم التحويل غير مضبوط حالياً'}</span></div>`;
        } else {
            detail.innerHTML = `<i class="fas fa-university" aria-hidden="true"></i><div><strong>InstaPay</strong><span>${settings.instapay || 'الحساب غير مضبوط حالياً'}</span></div>`;
        }
    }
}

function applyStandaloneCoupon() {
    const input = document.getElementById('standalone-coupon-input');
    const message = document.getElementById('standalone-coupon-message');
    const code = String(input?.value || '').trim();
    if (!code) {
        if (message) message.textContent = 'اكتب كود الكوبون أولاً.';
        return;
    }
    const coupons = JSON.parse(localStorage.getItem('storeCoupons') || '[]');
    const coupon = coupons.find(item => String(item.code || '').trim().toLowerCase() === code.toLowerCase());
    if (!coupon) {
        appliedCoupon = null;
        if (message) message.textContent = 'الكوبون غير صحيح.';
        renderStandaloneCart();
        return;
    }
    const today = new Date();
    const expiry = coupon.expiry ? new Date(`${coupon.expiry}T23:59:59`) : null;
    if (expiry && today > expiry) {
        appliedCoupon = null;
        if (message) message.textContent = 'انتهت صلاحية الكوبون.';
        renderStandaloneCart();
        return;
    }
    const subtotal = cart.reduce((sum, item) => sum + Number(item.price) * Number(item.qty), 0);
    if (subtotal < Number(coupon.minSpend || 0)) {
        appliedCoupon = null;
        if (message) message.textContent = `الحد الأدنى للكوبون ${Number(coupon.minSpend)} ج.م`;
        renderStandaloneCart();
        return;
    }
    appliedCoupon = {code: coupon.code, type: coupon.type, value: Number(coupon.value)};
    if (message) message.textContent = 'تم تطبيق الكوبون بنجاح.';
    renderStandaloneCart();
}

function getStandaloneRecommendations() {
    const cartCategories = new Set(cart.map(item => normalizeStoreCategory(item.category)).filter(Boolean));
    const cartIds = new Set(cart.map(item => String(item.id)));
    return products
        .filter(product => !cartIds.has(String(product.id)) && product.stock !== 'out')
        .sort((left, right) => {
            const leftMatch = cartCategories.has(normalizeStoreCategory(left.category));
            const rightMatch = cartCategories.has(normalizeStoreCategory(right.category));
            return Number(rightMatch) - Number(leftMatch);
        })
        .slice(0, 8);
}

function renderStandaloneCart() {
    const container = document.getElementById('standalone-cart-items');
    if (!container) return;
    const count = cart.reduce((sum, item) => sum + (Number(item.qty) || 0), 0);

    container.innerHTML = cart.length ? cart.map((item, index) => `
        <article class="standalone-cart-item">
            <img src="${escapeAcademyHtml(getProductImageSource(item.image))}" alt="${escapeAcademyHtml(item.name)}" onerror="this.onerror=null;this.src='category-images/default.svg'">
            <div class="standalone-cart-item-info">
                <strong>${escapeAcademyHtml(item.name)}</strong>
                <span>${escapeAcademyHtml(item.category || 'منتج')}</span>
                <b>${Number(item.price || 0).toLocaleString('ar-EG')} ${getCurrencyLabel()}</b>
            </div>
            <div class="standalone-cart-item-actions">
                <button type="button" onclick="changeQty(${index},-1)" aria-label="تقليل الكمية"><i class="fas fa-minus"></i></button>
                <strong>${item.qty}</strong>
                <button type="button" onclick="changeQty(${index},1)" aria-label="زيادة الكمية"><i class="fas fa-plus"></i></button>
                <button type="button" class="standalone-cart-remove" onclick="removeFromCart(${index})" aria-label="حذف الصنف"><i class="fas fa-trash"></i></button>
            </div>
        </article>
    `).join('') : `
        <div class="standalone-cart-empty">
            <i class="fas fa-shopping-basket" aria-hidden="true"></i>
            <h3>السلة فارغة</h3>
            <p>ابدأ بإضافة أصنافك المفضلة من المتجر.</p>
            <a href="index.html">تصفح المنتجات</a>
        </div>
    `;

    const subtotal = cart.reduce((sum, item) => sum + Number(item.price) * Number(item.qty), 0);
    let discount = 0;
    if (appliedCoupon) {
        discount = appliedCoupon.type === 'percent'
            ? subtotal * Number(appliedCoupon.value) / 100
            : Number(appliedCoupon.value);
    }
    const total = Math.max(0, subtotal - discount);
    const totals = document.getElementById('standalone-cart-totals');
    if (totals) {
        totals.innerHTML = `
            <div><span>المجموع الفرعي</span><strong>${Math.floor(subtotal).toLocaleString('ar-EG')} ${getCurrencyLabel()}</strong></div>
            ${discount ? `<div class="standalone-discount"><span>الخصم${appliedCoupon ? ` (${escapeAcademyHtml(appliedCoupon.code)})` : ''}</span><strong>-${Math.floor(discount).toLocaleString('ar-EG')} ${getCurrencyLabel()}</strong></div>` : ''}
            <div class="standalone-grand-total">
                <span>الإجمالي</span>
                <div class="standalone-grand-total-values">
                    <strong id="total-price">${Math.floor(total).toLocaleString('ar-EG')} <small>${getCurrencyLabel()}</small></strong>
                    <span class="standalone-total-count" aria-label="${count} ${count === 1 ? 'صنف' : 'أصناف'}">${count}</span>
                </div>
            </div>
        `;
    }

    const recommendations = document.getElementById('standalone-recommendations-grid');
    if (recommendations) {
        recommendations.innerHTML = getStandaloneRecommendations().map(product => `
            <article class="standalone-recommendation-card">
                <img src="${escapeAcademyHtml(getProductImageSource(product.image))}" alt="${escapeAcademyHtml(product.name)}" loading="lazy" onerror="this.onerror=null;this.src='category-images/default.svg'">
                <strong>${escapeAcademyHtml(product.name)}</strong>
                <span>${Number(product.price || 0).toLocaleString('ar-EG')} ${getCurrencyLabel()}</span>
                <button type="button" onclick="addStandaloneProduct(${JSON.stringify(String(product.id))})">
                    <i class="fas fa-cart-plus" aria-hidden="true"></i> إضافة للسلة
                </button>
            </article>
        `).join('') || '<p class="standalone-recommendations-empty">لا توجد منتجات إضافية حالياً.</p>';
    }
}

function addStandaloneProduct(id) {
    const normalizedId = String(id);
    let product = products.find(item => String(item.id) === normalizedId);
    if (!product) {
        product = products.find(item => String(item.name).trim() === normalizedId);
    }
    if (!product) {
        showStoreToast && showStoreToast('تعذر العثور على هذا الصنف حالياً.');
        return;
    }
    addToCart(product.id);
    renderStandaloneCart();
}

function openStandaloneProduct(id) {
    window.location.href = `index.html#product-${encodeURIComponent(id)}`;
}

function submitStandaloneOrder(event) {
    event.preventDefault();
    submitProductOrder(event);
}

function initializeStandaloneCart() {
    initializeCustomerContactForms();
    toggleStandalonePayment(selectedPaymentMethod === 'vodafone' ? 'vodafone'
        : selectedPaymentMethod === 'instapay' ? 'instapay' : 'cash',
    document.querySelector(`.standalone-payment-option[data-payment="${selectedPaymentMethod === 'vodafone' ? 'vodafone'
        : selectedPaymentMethod === 'instapay' ? 'instapay' : 'cash'}"]`));
    renderStandaloneCart();
}

function toggleCart(s){ 
    const c = document.getElementById('cart-sidebar');
    const o = document.getElementById('overlay');
    if (!c || !o) return;
    if(s) {
        if (c.classList.contains('active')) cancelCartAutoClose();
        c.classList.add('active');
        o.classList.add('active');
    }
    else {
        cancelCartAutoClose();
        c.classList.remove('active');
        o.classList.remove('active');
    }
    syncCartNavState();
}

// مزامنة حالة زر السلة في الشريط السفلي مع فتح/غلق الدرج، وإخفاء الشريط أثناء فتح أي درج.
function syncCartNavState() {
    const cartSidebar = document.getElementById('cart-sidebar');
    const wishlistSidebar = document.getElementById('wishlist-sidebar');
    const cartOpen = Boolean(cartSidebar && cartSidebar.classList.contains('active'));
    const wishlistOpen = Boolean(wishlistSidebar && wishlistSidebar.classList.contains('active'));
    const navButton = document.querySelector('.mobile-bottom-nav [data-nav="cart"]');
    if (navButton) {
        navButton.classList.toggle('active', cartOpen);
        navButton.setAttribute('aria-expanded', String(cartOpen));
        if (cartOpen) navButton.setAttribute('aria-current', 'true');
        else navButton.removeAttribute('aria-current');
    }
    document.body.classList.toggle('nav-covered', cartOpen || wishlistOpen);
}

// زر السلة في الشريط السفلي: فتح/غلق بنظام التبديل (Toggle).
function toggleCartFromNav() {
    const cartSidebar = document.getElementById('cart-sidebar');
    if (!cartSidebar) return;
    toggleCart(!cartSidebar.classList.contains('active'));
}

function togglePayment(method, selectedButton) {
    const details = {
        cash: document.getElementById('cash-info'),
        vodafone: document.getElementById('vodafone-info'),
        instapay: document.getElementById('instapay-info')
    };
    const wasExpanded = selectedButton.getAttribute('aria-expanded') === 'true';
    const shouldExpand = selectedPaymentMethod !== method || !wasExpanded;
    selectedPaymentMethod = method;
    Object.entries(details).forEach(([key, element]) => {
        if (element) {
            const isVisible = key === method && shouldExpand;
            element.hidden = !isVisible;
            element.style.display = isVisible ? 'block' : 'none';
        }
    });
    document.querySelectorAll('.cart-payment-option').forEach(button => {
        const isSelected = button === selectedButton;
        button.classList.toggle('active', isSelected);
        button.setAttribute('aria-pressed', String(isSelected));
        button.setAttribute('aria-expanded', String(isSelected && shouldExpand));
    });
    syncCheckoutPaymentFields();
}

// إظهار حقول التوصيل (المحافظة + ملاحظات التوصيل) فقط عند اختيار الدفع عند الاستلام
function syncCheckoutPaymentFields() {
    const dialog = document.getElementById('product-checkout-dialog');
    if (!dialog) return;
    const isCash = selectedPaymentMethod === 'cash';
    dialog.querySelectorAll('[data-cash-field]').forEach(field => {
        field.hidden = !isCash;
        const cityInput = field.querySelector('input[name="city"]');
        if (cityInput) cityInput.required = isCash;
    });
}

document.addEventListener('DOMContentLoaded', () => {
    const cartSidebar = document.getElementById('cart-sidebar');
    if (!cartSidebar) return;
    const refreshAutoClose = () => {
        if (cartAutoCloseTimer) scheduleCartAutoClose();
    };
    cartSidebar.addEventListener('pointerdown', refreshAutoClose);
    cartSidebar.addEventListener('keydown', refreshAutoClose);
});

// --- نظام الكوبونات ---
function applyCoupon() {
    const code = document.getElementById('coupon-input').value.trim().toUpperCase();
    const coupons = JSON.parse(localStorage.getItem('storeCoupons')) || [];
    const coupon = coupons.find(c => c.code === code);
    const msg = document.getElementById('coupon-msg');

    // حساب المجموع الفرعي للتحقق من الحد الأدنى
    let subTotal = cart.reduce((s,i)=>s+(i.price*i.qty), 0);

    if(coupon) {
        const today = new Date().toISOString().split('T')[0];
        // التحقق من تاريخ الصلاحية
        if (coupon.expiry && coupon.expiry < today) {
            appliedCoupon = null;
            msg.style.color = '#e74c3c';
            msg.innerText = '❌ هذا الكوبون منتهي الصلاحية.';
            updateCartUI();
            return;
        }
        // التحقق من الحد الأدنى للطلب
        if (coupon.minSpend && subTotal < coupon.minSpend) {
            appliedCoupon = null;
            msg.style.color = '#e74c3c';
            msg.innerText = `❌ يجب أن تكون قيمة السلة ${coupon.minSpend} ${getCurrencyLabel()} على الأقل.`;
            updateCartUI();
            return;
        }

        appliedCoupon = coupon;
        msg.style.color = '#27ae60';
        msg.innerText = `✅ تم تطبيق خصم ${coupon.value}${coupon.type === 'percent' ? '%' : getCurrencyLabel()}`;
    } else {
        appliedCoupon = null;
        msg.style.color = '#e74c3c';
        msg.innerText = '❌ الكوبون غير صحيح أو منتهي';
    }
    updateCartUI();
}

function sendToWhatsApp() {
    if(cart.length === 0) {
        alert('السلة فارغة! الرجاء إضافة منتجات أولاً.');
        return;
    }
    updateProductOrderSummary();
    syncCheckoutPaymentFields();
    toggleCart(false);
    openStoreForm('product-checkout-dialog');
}

function submitProductOrder(event) {
    event.preventDefault();
    if (!cart.length) {
        alert('السلة فارغة! الرجاء إضافة منتجات أولاً.');
        closeStoreForm('product-checkout-dialog');
        return;
    }

    const form = event.currentTarget;
    const contact = getCustomerFormData(form);
    if (!validateCustomerContact(contact)) return;
    const settings = JSON.parse(localStorage.getItem('storeSettings') || '{}');
    const whatsappNumber = getWhatsAppNumber(settings.whatsapp || '201551831308');
    if (whatsappNumber.length < 7 || whatsappNumber.length > 15) {
        alert('رقم واتساب المتجر غير مضبوط. يرجى التواصل مع المتجر.');
        return;
    }

    saveCustomerContactData(contact);
    const details = cart.map(item => `${item.name} (${item.qty})`).join('\n');
    const paymentText = getSelectedPaymentLabel();
    const paymentNote = selectedPaymentMethod === 'cash'
        ? getStoreSettingText('payment_cash_note', 'الدفع نقداً للمندوب عند استلام الطلب، مع مراجعة المنتجات قبل السداد.')
        : '';
    const orderTemplate = String(settings.order_whatsapp_template || '').trim()
        || 'طلب جديد من متجر {brand}\nالاسم: {name}\nرقم الهاتف: {phone}\nالمحافظة / المدينة: {city}\nالعنوان: {address}\nملاحظات التوصيل: {notes}\n\nالمنتجات:\n{items}\nكوبون الخصم: {coupon}\nالإجمالي النهائي: {total} {currency}\nطريقة الدفع: {payment}\n{payment_note}\n\nرابط المتجر: {url}';
    const message = formatStoreTemplate(orderTemplate, {
        brand: String(settings.brand_name || 'مشالى').trim(),
        name: contact.name,
        phone: contact.phone,
        city: contact.city,
        address: contact.address,
        notes: contact.notes,
        items: details,
        coupon: appliedCoupon ? appliedCoupon.code : '',
        total: document.getElementById('total-price')?.innerText || '0',
        currency: getCurrencyLabel(),
        payment: paymentText,
        payment_note: paymentNote,
        url: getStoreUrl(),
        store_url: getStoreUrl()
    });

    const history = JSON.parse(localStorage.getItem('orderHistory') || '[]');
    history.unshift({
        date: new Date().toLocaleString('ar-EG'),
        details
    });
    localStorage.setItem('orderHistory', JSON.stringify(history.slice(0, 15)));
    window.open(`https://wa.me/${whatsappNumber}?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
    closeStoreForm('product-checkout-dialog');
}

// --- نظام البحث ---
function searchProducts() {
    const input = document.getElementById('search-input');
    currentProductSearch = input ? input.value.trim() : '';
    applyProductFilters();
}

function clearProductSearch() {
    const input = document.getElementById('search-input');
    if (input) {
        input.value = '';
        input.focus();
    }
    currentProductSearch = '';
    applyProductFilters();
}

// --- نظام الترتيب ---
function sortProducts(sortType) {
    currentSort = sortType;
    applyProductFilters();
}

// --- تأثير التحميل الذكي (Skeletons) ---
function showSkeletons() {
    const grid = document.getElementById('products-grid');
    if(!grid) return;
    grid.innerHTML = Array(6).fill(0).map(() => `<div class="skeleton-card"></div>`).join('');
}

// نظام إشعارات المشترين المتعددة (قائمة تلقائية)
let socialProofMessages = [];
let socialProofIndex = 0;
let socialProofTimer = null;

function showSocialProof(message) {
    let toast = document.getElementById('social-toast');
    if(!toast) {
        toast = document.createElement('div');
        toast.id = 'social-toast';
        toast.className = 'social-proof-toast';
        document.body.appendChild(toast);
    }

    toast.replaceChildren();
    const icon = document.createElement('i');
    icon.className = 'fas fa-bullhorn';
    icon.style.marginLeft = '8px';
    icon.style.color = 'var(--primary)';
    toast.append(icon, document.createTextNode(` ${message.text}`));
    toast.classList.remove('show');
    void toast.offsetWidth;
    toast.classList.add('show');
}

function startSocialProof() {
    if (socialProofTimer) clearTimeout(socialProofTimer);
    const storedMessages = localStorage.getItem('proofMessages');
    socialProofMessages = storedMessages ? JSON.parse(storedMessages) : [];
    if (socialProofMessages.length && typeof socialProofMessages[0] === 'string') {
        socialProofMessages = socialProofMessages.map(text => ({ text, duration: 5, interval: 16 }));
    }
    if (socialProofMessages.length === 0 && storedMessages === null) {
        const savedText = localStorage.getItem('proofText');
        socialProofMessages = savedText
            ? savedText.split(',').map(text => ({ text: text.trim(), duration: 5, interval: 16 })).filter(item => item.text)
            : [];
    }
    if (!socialProofMessages.length) return;

    socialProofIndex = 0;
    const showNext = () => {
        const message = socialProofMessages[socialProofIndex % socialProofMessages.length];
        socialProofIndex++;
        showSocialProof(message);
        const duration = Number(message.duration) > 0 ? Number(message.duration) : 4;
        const interval = Number(message.interval) >= 0 ? Number(message.interval) : 16;
        socialProofTimer = setTimeout(() => {
            const toast = document.getElementById('social-toast');
            if (toast) toast.classList.remove('show');
            socialProofTimer = setTimeout(showNext, interval * 1000);
        }, duration * 1000);
    };
    socialProofTimer = setTimeout(showNext, 5000);
}

// --- تحديث العداد التنازلي للعروض ---
setInterval(() => {
    let expiredOfferVisible = false;
    const campaignJustExpired = updateOffersCampaignCountdown();
    document.querySelectorAll('.countdown-timer').forEach(el => {
        const end = Number(el.dataset.ends);
        const now = new Date().getTime();
        const diff = end - now;
        
        if(!Number.isFinite(end)) {
            el.textContent = 'تاريخ العرض غير صالح';
        } else if(diff <= 0) {
            if (!el.dataset.expired) expiredOfferVisible = true;
            el.dataset.expired = 'true';
            if (!el.classList.contains('is-expired')) {
                el.classList.add('is-expired');
                el.textContent = 'انتهى العرض ⌛';
            }
        } else {
            el.classList.remove('is-expired');
            const d = Math.floor(diff / (1000 * 60 * 60 * 24));
            const h = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
            const m = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
            const s = Math.floor((diff % (1000 * 60)) / 1000);
            const values = {days: d, hours: h, minutes: m, seconds: s};
            Object.entries(values).forEach(([unit, value]) => {
                const element = el.querySelector(`[data-product-unit="${unit}"]`);
                if (!element) return;
                const displayValue = value.toLocaleString('ar-EG', {
                    minimumIntegerDigits: unit === 'days' ? 1 : 2,
                    useGrouping: false
                });
                if (element.textContent === displayValue) return;
                element.textContent = displayValue;
                element.classList.remove('is-ticking');
                void element.offsetWidth;
                element.classList.add('is-ticking');
            });
        }
    });
    if (campaignJustExpired) renderCategories();
    if (expiredOfferVisible || campaignJustExpired) {
        renderOffersCatalog();
        if (currentCategory === 'offers') filterByCategory('offers');
    }
}, 1000);

// --- مشاركة المنتج ---
function shareProduct(id, event) {
    if (event) event.stopPropagation();
    const product = products.find(p => p.id === id);
    if (!product) return;
    const settings = JSON.parse(localStorage.getItem('storeSettings')) || {};
    const storeName = String(settings.brand_name || 'مشالى').trim();
    const whatsappNumber = String(settings.whatsapp || '201551831308').replace(/\D/g, '');
    const price = Number(product.price) || 0;
    const oldPrice = Number(product.originalPrice || product.oldPrice) || 0;
    const description = String(product.description || product.desc || '').trim();
    const specs = Array.isArray(product.specs)
        ? product.specs.filter(Boolean).join('، ')
        : String(product.specs || '').trim();
    const currencyLabel = getCurrencyLabel();
    const message = [
        `مرحباً، أود الاستفسار عن هذا المنتج من متجر ${storeName}:`,
        '',
        `اسم الصنف: ${product.name}`,
        `السعر: ${price.toLocaleString('ar-EG')} ${currencyLabel}`,
        oldPrice > price ? `السعر قبل الخصم: ${oldPrice.toLocaleString('ar-EG')} ${currencyLabel}` : '',
        description ? `التفاصيل: ${description}` : '',
        specs ? `المواصفات: ${specs}` : '',
        `التوفر: ${getProductAvailabilityText(product.stock)}`,
        product.image ? `صورة المنتج: ${product.image}` : '',
        `رقم واتساب المتجر: +${whatsappNumber}`,
        `رابط المتجر: ${getStoreUrl()}`
    ].filter(Boolean).join('\n');
    window.open(`https://wa.me/${whatsappNumber}?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
}

// --- الإشعار الترحيبي (يظهر أول مرة فقط) ---
// --- الدخول السري للوحة التحكم ---
let adminClicks = 0;
let adminClickResetTimer = null;
function triggerAdmin(event) {
    if (event) event.preventDefault();
    clearTimeout(adminClickResetTimer);
    adminClicks++;
    if (adminClicks >= 5) {
        adminClicks = 0;
        window.location.href = 'admin.html';
        return;
    }
    adminClickResetTimer = setTimeout(() => { adminClicks = 0; }, 5000);
}

function setMobileNavActive(section) {
    document.querySelectorAll('.mobile-bottom-nav [data-nav]').forEach(item => {
        item.classList.toggle('active', item.dataset.nav === section);
        if (item.dataset.nav === section) item.setAttribute('aria-current', 'page');
        else item.removeAttribute('aria-current');
    });
}

function scrollToStoreCatalog() {
    const catalog = document.getElementById('store-catalog');
    if (!catalog) return;
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    window.requestAnimationFrame(() => catalog.scrollIntoView({behavior, block: 'start'}));
}

function resetStoreFilters() {
    const needsReset = currentCategory !== 'الكل' || Boolean(currentProductSearch) || currentSort !== 'default';
    currentProductSearch = '';
    const searchInput = document.getElementById('search-input');
    if (searchInput) searchInput.value = '';
    const clearButton = document.getElementById('search-clear-btn');
    if (clearButton) clearButton.hidden = true;
    const sortSelect = document.getElementById('product-sort');
    if (sortSelect) sortSelect.value = 'default';
    currentSort = 'default';
    if (needsReset) filterByCategory('الكل');
}

// زر منتصف الشريط السفلي: الرئيسية + بوابة الدخول السري للإدارة (خمس ضغطات متتالية).
function navigateMobileHome(event) {
    if (event) event.preventDefault();
    navigateMobileSection('home');
    triggerAdmin(event);
}

function navigateStoreHome(event, button) {
    if (event) event.preventDefault();
    animateStoreModeSwitch(event, button);
    navigateMobileSection('home');
    triggerAdmin(event);
}

function navigateMobileSection(section) {
    if (section === 'home') {
        setMobileNavActive('home');
        resetStoreFilters();
        window.scrollTo({top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
        return;
    }
    if (section === 'offers') {
        setMobileNavActive('offers');
        filterByCategory('offers');
        animateStoreCatalogHeading();
        scrollToStoreCatalog();
        return;
    }
    if (section === 'categories') {
        setMobileNavActive('categories');
        const categoryBar = document.querySelector('.market-category-bar');
        if (categoryBar) {
            const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
            categoryBar.scrollIntoView({behavior, block: 'start'});
        }
        return;
    }
    if (section === 'videos') {
        setMobileNavActive('videos');
        window.location.href = 'academy.html';
    }
}

// روابط الوصول المباشر من الشريط السفلي في صفحة الأكاديمية (index.html#offers ...).
function handleStoreDeepLink() {
    if (!document.getElementById('products-grid')) return;
    const hash = String(window.location.hash || '');
    if (/^#product-/i.test(hash)) {
        let productId = '';
        try {
            productId = decodeURIComponent(hash.slice('#product-'.length));
        } catch (error) {
            return;
        }
        const product = products.find(item => String(item.id) === productId);
        if (product) openProductDetails(product.id);
        return;
    }
    const normalizedHash = hash.toLowerCase();
    if (normalizedHash === '#offers') {
        navigateMobileSection('offers');
    } else if (normalizedHash === '#cart' || normalizedHash === '#cart-sidebar') {
        toggleCart(true);
    } else if (normalizedHash === '#maintenance') {
        window.location.href = 'maintenance.html';
        setMobileNavActive('maintenance');
    } else if (normalizedHash === '#categories' || normalizedHash === '#product-cats') {
        navigateMobileSection('categories');
    }
}

function applyMobileBottomNavigation(settings = {}) {
    const nav = document.getElementById('mobile-bottom-nav');
    const academyNav = document.getElementById('academy-mobile-bottom-nav');
    const enabled = isStoreSettingEnabled(settings.bottom_nav_enabled, true);

    [nav, academyNav].forEach(element => {
        if (element) element.hidden = !enabled;
    });
    if (!enabled) return;

    const labels = {
        offers: settings.bottom_nav_offers_label || 'التخفيضات',
        reels: settings.bottom_nav_reels_label || 'الريلز',
        cart: settings.bottom_nav_cart_label || 'السلة',
        home: settings.bottom_nav_home_label || settings.bottom_nav_store_label || 'الرئيسية',
        maintenance: settings.bottom_nav_maintenance_label || 'الصيانة',
        videos: settings.bottom_nav_videos_label || 'الفيديوهات'
    };
    const labelsBySelector = [
        ['#mobile-nav-reels-label', labels.reels],
        ['#academy-mobile-reels-label', labels.reels],
        ['#mobile-nav-offers-label', labels.offers],
        ['#academy-mobile-offers-label', labels.offers],
        ['#mobile-nav-cart-label', labels.cart],
        ['#academy-mobile-cart-label', labels.cart],
        ['#mobile-nav-store-label', labels.home],
        ['#academy-mobile-store-label', labels.home],
        ['#mobile-nav-maintenance-label', labels.maintenance],
        ['#academy-mobile-maintenance-label', labels.maintenance],
        ['#mobile-nav-videos-label', labels.videos],
        ['#academy-mobile-videos-label', labels.videos]
    ];
    labelsBySelector.forEach(([selector, value]) => {
        document.querySelectorAll(selector).forEach(element => { element.textContent = value; });
    });

    const maintenanceVisible = isStoreSettingEnabled(settings.maintenance_enabled);
    if (nav) nav.classList.toggle('nav-maintenance-hidden', !maintenanceVisible);
    if (academyNav) academyNav.classList.toggle('nav-maintenance-hidden', !maintenanceVisible);
    const academyMaintenance = document.getElementById('academy-mobile-nav-maintenance');
    if (academyMaintenance) academyMaintenance.hidden = !maintenanceVisible;

    const logoUrl = getCampaignUrl(settings.brand_logo_image || 'logo.png');
    ['mobile-nav-store-logo', 'academy-mobile-store-logo'].forEach(id => {
        const logo = document.getElementById(id);
        if (logo && logoUrl) {
            logo.src = logoUrl;
            logo.alt = `شعار ${settings.brand_name || 'مشالى'}`;
        }
    });
    const activeColor = /^#[0-9a-f]{6}$/i.test(String(settings.bottom_nav_active_color || ''))
        ? settings.bottom_nav_active_color
        : '';
    if (activeColor) document.documentElement.style.setProperty('--bottom-nav-active', activeColor);
}

function initializeOneSignalPush(settings = {}) {
    const appId = String(settings.onesignal_app_id || '').trim();
    if (!isStoreSettingEnabled(settings.onesignal_enabled, false) || !appId) return;
    if (window.OneSignal || document.querySelector('script[data-onesignal-sdk]')) return;

    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async function(OneSignal) {
        await OneSignal.init({
            appId,
            allowLocalhostAsSecureOrigin: window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1',
            notifyButton: { enable: false }
        });
    });
    const sdk = document.createElement('script');
    sdk.defer = true;
    sdk.dataset.onesignalSdk = 'true';
    sdk.src = 'https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js';
    document.head.appendChild(sdk);
}

// ===== نظام الفاتورة =====
let invoices = JSON.parse(localStorage.getItem('storeInvoices')) || [];

// إضافة بند جديد للفاتورة
function addInvoiceItem() {
    const container = document.getElementById('invoice-items-container');
    const itemRow = document.createElement('div');
    itemRow.className = 'invoice-item-row';
    itemRow.style.cssText = 'display: grid; grid-template-columns: 2fr 1fr 1fr 1fr auto; gap: 10px; margin-bottom: 10px; align-items: end;';
    
    itemRow.innerHTML = `
        <div class="form-group">
            <input type="text" class="item-name" placeholder="مثال: هارد SSD">
        </div>
        <div class="form-group">
            <input type="number" class="item-quantity" value="1" min="1" oninput="updateInvoiceItemTotal(this)" onchange="updateInvoiceItemTotal(this)">
        </div>
        <div class="form-group">
            <input type="number" class="item-price" placeholder="0" oninput="updateInvoiceItemTotal(this)" onchange="updateInvoiceItemTotal(this)">
        </div>
        <div class="form-group">
            <input type="number" class="item-total" readonly style="background: #f0f0f0;">
        </div>
        <button type="button" class="btn btn-danger btn-small" onclick="removeInvoiceItem(this)">حذف</button>
    `;
    
    container.appendChild(itemRow);
    updateInvoiceTotals();
}

// تحديث الإجمالي لكل بند
function updateInvoiceItemTotal(input) {
    const row = input.closest('.invoice-item-row');
    const quantity = parseFloat(row.querySelector('.item-quantity').value) || 0;
    const price = parseFloat(row.querySelector('.item-price').value) || 0;
    const total = quantity * price;
    row.querySelector('.item-total').value = total.toFixed(2);
    updateInvoiceTotals();
}

// حذف بند من الفاتورة
function removeInvoiceItem(btn) {
    btn.closest('.invoice-item-row').remove();
    updateInvoiceTotals();
}

// تحديث الإجماليات
function updateInvoiceTotals() {
    const rows = document.querySelectorAll('.invoice-item-row');
    let subtotal = 0;
    
    rows.forEach(row => {
        const total = parseFloat(row.querySelector('.item-total').value) || 0;
        subtotal += total;
    });
    
    // عرض الإجمالي الفرعي
    const subtotalDisplay = document.getElementById('invoice-subtotal-display');
    if (subtotalDisplay) {
        subtotalDisplay.textContent = subtotal.toFixed(2) + ' ج.م';
    }
    
    // حساب الخصم
    const discountRate = parseFloat(document.getElementById('invoice-discount')?.value) || 0;
    const discount = (subtotal * discountRate) / 100;
    
    // حساب الإجمالي بعد الخصم
    const afterDiscount = subtotal - discount;
    
    // حساب الرسوم
    const feesRate = parseFloat(document.getElementById('invoice-fees')?.value) || 0;
    const fees = (afterDiscount * feesRate) / 100;
    
    // حساب الضريبة
    const taxRate = parseFloat(document.getElementById('invoice-tax-rate')?.value) || 14;
    const tax = (afterDiscount * taxRate) / 100;
    
    // حساب الإجمالي النهائي
    const total = afterDiscount + fees + tax;
    
    // عرض الخصم
    const discountDisplay = document.getElementById('invoice-discount-display');
    if (discountDisplay) {
        discountDisplay.textContent = discount.toFixed(2) + ' ج.م';
    }
    
    // عرض الرسوم
    const feesDisplay = document.getElementById('invoice-fees-display');
    if (feesDisplay) {
        feesDisplay.textContent = fees.toFixed(2) + ' ج.م';
    }
    
    // عرض الضريبة
    const taxDisplay = document.getElementById('invoice-tax-display');
    if (taxDisplay) {
        taxDisplay.textContent = tax.toFixed(2) + ' ج.م';
    }
    
    // عرض الإجمالي النهائي
    const totalDisplay = document.getElementById('invoice-total-display');
    if (totalDisplay) {
        totalDisplay.textContent = total.toFixed(2) + ' ج.م';
    }
    
    return subtotal;
}

// إنشاء فاتورة جديدة
function createInvoice() {
    const invoiceNumber = document.getElementById('invoice-number').value.trim();
    const invoiceDate = document.getElementById('invoice-date').value;
    const clientName = document.getElementById('invoice-client-name').value.trim();
    const clientPhone = document.getElementById('invoice-client-phone').value.trim();
    const clientEmail = document.getElementById('invoice-client-email').value.trim();
    const clientAddress = document.getElementById('invoice-client-address').value.trim();
    const taxNumber = document.getElementById('invoice-tax-number').value.trim();
    const taxRate = parseFloat(document.getElementById('invoice-tax-rate').value) || 14;
    const discountRate = parseFloat(document.getElementById('invoice-discount').value) || 0;
    const feesRate = parseFloat(document.getElementById('invoice-fees').value) || 0;
    const notes = document.getElementById('invoice-notes').value.trim();

    if (!invoiceNumber || !clientName || !invoiceDate) {
        alert('يرجى ملء البيانات الأساسية (رقم الفاتورة، اسم العميل، التاريخ)');
        return;
    }

    const items = [];
    const rows = document.querySelectorAll('.invoice-item-row');
    
    if (rows.length === 0) {
        alert('يرجى إضافة بند واحد على الأقل');
        return;
    }

    rows.forEach(row => {
        const name = row.querySelector('.item-name').value.trim();
        const quantity = parseFloat(row.querySelector('.item-quantity').value) || 0;
        const price = parseFloat(row.querySelector('.item-price').value) || 0;

        if (name && quantity > 0 && price > 0) {
            items.push({
                name,
                quantity,
                price,
                total: quantity * price
            });
        }
    });

    if (items.length === 0) {
        alert('يرجى ملء بيانات الأصناف بشكل صحيح');
        return;
    }

    const subtotal = items.reduce((sum, item) => sum + item.total, 0);
    const discount = (subtotal * discountRate) / 100;
    const afterDiscount = subtotal - discount;
    const fees = (afterDiscount * feesRate) / 100;
    const tax = (afterDiscount * taxRate) / 100;
    const total = afterDiscount + fees + tax;

    // التحقق من وجود فاتورة قيد التعديل
    if (window.editingInvoiceId) {
        // تحديث الفاتورة الموجودة
        const invoice = invoices.find(inv => inv.id === window.editingInvoiceId);
        if (invoice) {
            invoice.invoiceNumber = invoiceNumber;
            invoice.date = invoiceDate;
            invoice.client = {
                name: clientName,
                phone: clientPhone,
                email: clientEmail,
                address: clientAddress
            };
            invoice.taxNumber = taxNumber;
            invoice.taxRate = taxRate;
            invoice.discountRate = discountRate;
            invoice.feesRate = feesRate;
            invoice.items = items;
            invoice.subtotal = subtotal;
            invoice.discount = discount;
            invoice.afterDiscount = afterDiscount;
            invoice.fees = fees;
            invoice.tax = tax;
            invoice.total = total;
            invoice.notes = notes;
            
            localStorage.setItem('storeInvoices', JSON.stringify(invoices));
            alert('✅ تم تحديث الفاتورة بنجاح!');
        }
    } else {
        // إنشاء فاتورة جديدة
        const invoice = {
            id: Date.now(),
            invoiceNumber,
            date: invoiceDate,
            client: {
                name: clientName,
                phone: clientPhone,
                email: clientEmail,
                address: clientAddress
            },
            taxNumber,
            taxRate,
            discountRate,
            feesRate,
            items,
            subtotal,
            discount,
            afterDiscount,
            fees,
            tax,
            total,
            notes,
            createdAt: new Date().toLocaleString('ar-EG')
        };

        invoices.push(invoice);
        localStorage.setItem('storeInvoices', JSON.stringify(invoices));
        alert('✅ تم إنشاء الفاتورة بنجاح!');
    }
    
    resetInvoiceForm();
    displayInvoicesList();
}

// مسح نموذج الفاتورة
function resetInvoiceForm() {
    document.getElementById('invoice-number').value = '';
    document.getElementById('invoice-date').value = new Date().toISOString().split('T')[0];
    document.getElementById('invoice-client-name').value = '';
    document.getElementById('invoice-client-phone').value = '';
    document.getElementById('invoice-client-email').value = '';
    document.getElementById('invoice-client-address').value = '';
    document.getElementById('invoice-tax-number').value = '';
    document.getElementById('invoice-tax-rate').value = '14';
    document.getElementById('invoice-discount').value = '0';
    document.getElementById('invoice-fees').value = '0';
    document.getElementById('invoice-notes').value = '';
    
    const container = document.getElementById('invoice-items-container');
    container.innerHTML = '';
    addInvoiceItem(); // إضافة بند واحد فارغ
    updateInvoiceTotals(); // تحديث الإجماليات
    
    // مسح معرف الفاتورة المراد تعديلها
    window.editingInvoiceId = null;
    
    // استرجاع زر الإنشاء إلى حالته الأصلية
    const submitBtn = document.querySelector('button[onclick="createInvoice()"]');
    if (submitBtn) {
        submitBtn.textContent = '✅ إنشاء الفاتورة';
        submitBtn.style.background = '';
    }
}

// عرض قائمة الفواتير مع أزرار الإجراءات المحسّنة
function displayInvoicesList() {
    const tbody = document.getElementById('invoices-list-body');
    if (!tbody) return;

    tbody.innerHTML = '';

    if (invoices.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align: center; color: #999; padding: 30px;">لا توجد فواتير محفوظة</td></tr>';
        return;
    }

    invoices.forEach(invoice => {
        const row = document.createElement('tr');
        row.innerHTML = `
            <td><strong style="color: #0f172a;">${invoice.invoiceNumber}</strong></td>
            <td>${new Date(invoice.date).toLocaleDateString('ar-EG')}</td>
            <td><strong>${invoice.client.name}</strong></td>
            <td>${invoice.subtotal.toFixed(2)} ج.م</td>
            <td style="color: ${invoice.discount > 0 ? '#27ae60' : '#666'};">${(invoice.discount || invoice.tax || 0).toFixed(2)} ج.م</td>
            <td><strong style="color: #667eea; font-size: 1.05rem;">${invoice.total.toFixed(2)} ج.م</strong></td>
            <td>
                <button class="btn btn-primary btn-small" onclick="viewInvoice(${invoice.id})" title="عرض الفاتورة" style="padding: 6px 8px;">
                    <i class="fas fa-eye"></i>
                </button>
                <button class="btn btn-small" onclick="editInvoice(${invoice.id})" title="تعديل الفاتورة" style="padding: 6px 8px; background: #3498db; color: white;">
                    <i class="fas fa-edit"></i>
                </button>
                <button class="btn btn-success btn-small" onclick="printInvoice(${invoice.id})" title="طباعة" style="padding: 6px 8px;">
                    <i class="fas fa-print"></i>
                </button>
                <button class="btn btn-info btn-small" onclick="downloadInvoicePDF(${invoice.id})" title="تحميل PDF" style="padding: 6px 8px;">
                    <i class="fas fa-download"></i>
                </button>
                <button class="btn btn-small" onclick="downloadInvoiceJPEG(${invoice.id})" title="تحميل JPEG" style="padding: 6px 8px; background: #e67e22; color: white;">
                    <i class="fas fa-image"></i>
                </button>
                <button class="btn btn-small" onclick="sendInvoiceWhatsApp('${invoice.invoiceNumber}', '${invoice.client.phone}', ${invoice.total})" title="إرسال واتس" style="padding: 6px 8px; background: #25d366; color: white;">
                    <i class="fab fa-whatsapp"></i>
                </button>
                <button class="btn btn-danger btn-small" onclick="deleteInvoice(${invoice.id})" title="حذف" style="padding: 6px 8px;">
                    <i class="fas fa-trash"></i>
                </button>
            </td>
        `;
        tbody.appendChild(row);
    });
}

// معاينة الفاتورة من النموذج
function previewInvoice() {
    const invoiceNumber = document.getElementById('invoice-number').value.trim();
    const invoiceDate = document.getElementById('invoice-date').value;
    const clientName = document.getElementById('invoice-client-name').value.trim();
    const clientPhone = document.getElementById('invoice-client-phone').value.trim();
    const clientEmail = document.getElementById('invoice-client-email').value.trim();
    const clientAddress = document.getElementById('invoice-client-address').value.trim();
    const taxNumber = document.getElementById('invoice-tax-number').value.trim();
    const taxRate = parseFloat(document.getElementById('invoice-tax-rate').value) || 14;
    const discountRate = parseFloat(document.getElementById('invoice-discount').value) || 0;
    const feesRate = parseFloat(document.getElementById('invoice-fees').value) || 0;
    const notes = document.getElementById('invoice-notes').value.trim();

    if (!invoiceNumber || !clientName || !invoiceDate) {
        alert('يرجى ملء البيانات الأساسية (رقم الفاتورة، اسم العميل، التاريخ)');
        return;
    }

    const items = [];
    const rows = document.querySelectorAll('.invoice-item-row');
    
    if (rows.length === 0) {
        alert('يرجى إضافة بند واحد على الأقل');
        return;
    }

    rows.forEach(row => {
        const name = row.querySelector('.item-name').value.trim();
        const quantity = parseFloat(row.querySelector('.item-quantity').value) || 0;
        const price = parseFloat(row.querySelector('.item-price').value) || 0;

        if (name && quantity > 0 && price > 0) {
            items.push({ name, quantity, price, total: quantity * price });
        }
    });

    if (items.length === 0) {
        alert('يرجى ملء بيانات الأصناف بشكل صحيح');
        return;
    }

    const subtotal = items.reduce((sum, item) => sum + item.total, 0);
    const discount = (subtotal * discountRate) / 100;
    const afterDiscount = subtotal - discount;
    const fees = (afterDiscount * feesRate) / 100;
    const tax = (afterDiscount * taxRate) / 100;
    const total = afterDiscount + fees + tax;

    const invoice = {
        id: Date.now(),
        invoiceNumber,
        date: invoiceDate,
        client: { name: clientName, phone: clientPhone, email: clientEmail, address: clientAddress },
        taxNumber,
        taxRate,
        discountRate,
        feesRate,
        items,
        subtotal,
        discount,
        afterDiscount,
        fees,
        tax,
        total,
        notes,
        createdAt: new Date().toLocaleString('ar-EG')
    };

    displayInvoiceModal(invoice, true); // true = معاينة فقط
}

// عرض الفاتورة
function viewInvoice(invoiceId) {
    const invoice = invoices.find(inv => inv.id === invoiceId);
    if (!invoice) {
        alert('الفاتورة غير موجودة');
        return;
    }

    displayInvoiceModal(invoice);
}

// عرض نافذة الفاتورة المحسّنة مع QR و الخصم والرسوم
function displayInvoiceModal(invoice, isPreview = false) {
    let modal = document.getElementById('invoice-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'invoice-modal';
        modal.style.cssText = 'display: flex; position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: rgba(0,0,0,0.7); z-index: 4000; align-items: flex-start; justify-content: center; padding: 50px 20px; overflow-y: auto;';
        document.body.appendChild(modal);
    }

    let itemsHTML = '';
    invoice.items.forEach(item => {
        itemsHTML += '<tr>' +
            '<td style="padding: 12px; border: 1px solid #e2e8f0;">' + item.name + '</td>' +
            '<td style="text-align: center; padding: 12px; border: 1px solid #e2e8f0;">' + item.quantity + '</td>' +
            '<td style="text-align: right; padding: 12px; border: 1px solid #e2e8f0;">' + item.price.toFixed(2) + ' ج.م</td>' +
            '<td style="text-align: right; font-weight: bold; padding: 12px; border: 1px solid #e2e8f0;">' + item.total.toFixed(2) + ' ج.م</td>' +
            '</tr>';
    });

    // بناء القسم المالي
    let financialSection = '<div style="display: flex; justify-content: flex-end; margin-bottom: 20px;">' +
        '<div style="width: 380px; background: #f9f9f9; padding: 15px; border-radius: 8px; border: 1px solid #e2e8f0;">' +
        '<div style="display: flex; justify-content: space-between; padding: 10px 0; border-bottom: 1px solid #ddd; font-size: 0.95rem;">' +
        '<span>الإجمالي الفرعي:</span>' +
        '<span style="font-weight: bold;">' + invoice.subtotal.toFixed(2) + ' ج.م</span>' +
        '</div>';
    
    if (invoice.discountRate && invoice.discount > 0) {
        financialSection += '<div style="display: flex; justify-content: space-between; padding: 10px 0; border-bottom: 1px solid #ddd; color: #27ae60; font-size: 0.95rem;">' +
            '<span>خصم (' + invoice.discountRate + '%):</span>' +
            '<span style="font-weight: bold;">-' + invoice.discount.toFixed(2) + ' ج.م</span>' +
            '</div>';
    }
    
    if (invoice.afterDiscount && invoice.afterDiscount !== invoice.subtotal) {
        financialSection += '<div style="display: flex; justify-content: space-between; padding: 10px 0; border-bottom: 1px solid #ddd; font-size: 0.95rem; background: #f0f0f0; margin: 5px 0; padding: 10px;">' +
            '<span>الإجمالي بعد الخصم:</span>' +
            '<span style="font-weight: bold;">' + invoice.afterDiscount.toFixed(2) + ' ج.م</span>' +
            '</div>';
    }
    
    if (invoice.feesRate && invoice.fees > 0) {
        financialSection += '<div style="display: flex; justify-content: space-between; padding: 10px 0; border-bottom: 1px solid #ddd; color: #e74c3c; font-size: 0.95rem;">' +
            '<span>رسوم التحصيل (' + invoice.feesRate + '%):</span>' +
            '<span style="font-weight: bold;">+' + invoice.fees.toFixed(2) + ' ج.م</span>' +
            '</div>';
    }
    
    financialSection += '<div style="display: flex; justify-content: space-between; padding: 10px 0; border-bottom: 1px solid #ddd; font-size: 0.95rem;">' +
        '<span>الضريبة (' + invoice.taxRate + '%):</span>' +
        '<span style="font-weight: bold;">' + invoice.tax.toFixed(2) + ' ج.م</span>' +
        '</div>' +
        '<div style="display: flex; justify-content: space-between; padding: 12px; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; font-weight: bold; border-radius: 6px; font-size: 1.15rem; margin-top: 8px;">' +
        '<span>المجموع النهائي:</span>' +
        '<span>' + invoice.total.toFixed(2) + ' ج.م</span>' +
        '</div>' +
        '</div>' +
        '</div>';

    let notesHTML = '';
    if (invoice.notes) {
        notesHTML = '<div style="background: linear-gradient(135deg, #fef5e715 0%, #fff9c415 100%); padding: 18px; border-radius: 10px; border-right: 5px solid #e67e22; margin-bottom: 25px; border: 2px solid #e67e2240;">' +
            '<p style="margin: 0; font-weight: bold; margin-bottom: 10px; color: #0f172a; font-size: 1.05rem;">ملاحظات وشروط:</p>' +
            '<p style="margin: 0; color: #555; white-space: pre-wrap; font-size: 0.95rem; line-height: 1.6;">' + invoice.notes + '</p>' +
            '</div>';
    }

    let taxNumberHTML = '';
    if (invoice.taxNumber) {
        taxNumberHTML = '<p style="margin: 6px 0; color: #666; font-size: 0.9rem;">الرقم الضريبي: <strong>' + invoice.taxNumber + '</strong></p>';
    }

    modal.innerHTML = '<div style="background: white; width: 950px; max-width: 100%; padding: 30px; border-radius: 12px; position: relative; box-shadow: 0 20px 60px rgba(0,0,0,0.3);">' +
        '<button onclick="this.parentElement.parentElement.style.display=\'none\'" style="position: absolute; top: 15px; right: 15px; background: none; border: none; font-size: 1.8rem; cursor: pointer; color: #999; transition: 0.2s;"onmouseover="this.style.color=\'#f44336\'" onmouseout="this.style.color=\'#999\'">X</button>' +
        '<div id="invoice-content" style="border: 3px solid #0f172a; padding: 35px; font-family: \'Cairo\', sans-serif; color: #000; background: white;">' +
        '<div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 4px solid #0f172a; padding-bottom: 25px; margin-bottom: 30px;">' +
        '<div style="flex: 1;">' +
        '<h1 style="margin: 0; color: #0f172a; font-size: 2.2rem; font-weight: 900;">فاتورة</h1>' +
        '<p style="margin: 8px 0; color: #666; font-size: 0.95rem;"><strong>رقم الفاتورة:</strong> <span style="color: #0f172a; font-weight: bold; font-family: monospace;">' + invoice.invoiceNumber + '</span></p>' +
        '<p style="margin: 5px 0; color: #666; font-size: 0.95rem;"><strong>التاريخ:</strong> ' + new Date(invoice.date).toLocaleDateString('ar-EG') + '</p>' +
        '</div>' +
        '<div style="text-align: center; flex: 1;">' +
        '<p style="margin: 0; font-size: 3rem;">STORE</p>' +
        '<p style="margin: 5px 0; font-weight: bold; color: #0f172a; font-size: 1.1rem;">متجر مشالى</p>' +
        '<p style="margin: 3px 0; color: #e67e22; font-size: 0.9rem; font-weight: 600;">الإلكترونيات والتكنولوجيا</p>' +
        '</div>' +
        '<div id="invoice-qr" style="text-align: center; flex: 1;"></div>' +
        '</div>' +
        '<div style="display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 30px;">' +
        '<div style="background: linear-gradient(135deg, #667eea15 0%, #764ba215 100%); padding: 18px; border-radius: 10px; border: 2px solid #667eea40;">' +
        '<p style="margin: 0; font-weight: bold; color: #0f172a; margin-bottom: 10px; font-size: 1.05rem;">فاتورة إلى:</p>' +
        '<p style="margin: 6px 0; color: #0f172a; font-weight: 600; font-size: 1.05rem;">' + invoice.client.name + '</p>' +
        '<p style="margin: 5px 0; color: #666; font-size: 0.9rem;">' + invoice.client.phone + '</p>' +
        '<p style="margin: 5px 0; color: #666; font-size: 0.9rem;">' + invoice.client.email + '</p>' +
        '<p style="margin: 5px 0; color: #666; font-size: 0.9rem;">' + invoice.client.address + '</p>' +
        '</div>' +
        '<div style="background: linear-gradient(135deg, #f093fb15 0%, #f5576c15 100%); padding: 18px; border-radius: 10px; border: 2px solid #f5576c40; text-align: right;">' +
        '<p style="margin: 0; font-weight: bold; color: #0f172a; margin-bottom: 10px; font-size: 1.05rem;">من:</p>' +
        '<p style="margin: 6px 0; font-weight: 600; color: #0f172a; font-size: 1.05rem;">متجر مشالى</p>' +
        taxNumberHTML +
        '<p style="margin: 6px 0; color: #666; font-size: 0.9rem;">التاريخ: <strong>' + new Date(invoice.date).toLocaleDateString('ar-EG') + '</strong></p>' +
        '</div>' +
        '</div>' +
        '<table style="width: 100%; border-collapse: collapse; margin-bottom: 25px;">' +
        '<thead>' +
        '<tr style="background: linear-gradient(135deg, #0f172a 0%, #1a2332 100%); color: white;">' +
        '<th style="border: 1px solid #ddd; padding: 14px; text-align: right; font-weight: 700;">البند</th>' +
        '<th style="border: 1px solid #ddd; padding: 14px; text-align: center; font-weight: 700;">الكمية</th>' +
        '<th style="border: 1px solid #ddd; padding: 14px; text-align: right; font-weight: 700;">السعر الواحد</th>' +
        '<th style="border: 1px solid #ddd; padding: 14px; text-align: right; font-weight: 700;">الإجمالي</th>' +
        '</tr>' +
        '</thead>' +
        '<tbody>' +
        itemsHTML +
        '</tbody>' +
        '</table>' +
        financialSection +
        notesHTML +
        '<div style="margin-top: 35px; display: flex; justify-content: space-between; align-items: flex-end; padding-top: 25px; border-top: 2px solid #ddd;">' +
        '<div style="text-align: center; width: 200px;">' +
        '<p style="border-bottom: 2px solid #000; height: 60px; margin-bottom: 8px;"></p>' +
        '<p style="margin: 0; font-size: 0.95rem; color: #0f172a; font-weight: bold;">توقيع المسؤول</p>' +
        '</div>' +
        '<div style="text-align: center; flex: 1;">' +
        '<p style="margin: 0; color: #0f172a; font-weight: bold; font-size: 1.1rem;">شكرا لتعاملكم معنا</p>' +
        '<p style="margin: 8px 0; color: #999; font-size: 0.85rem;">نتمنى لكم تجربة تسوق ممتعة وخدمة على أعلى مستوى</p>' +
        '</div>' +
        '</div>' +
        '</div>' +
        '<div style="display: flex; gap: 12px; justify-content: center; margin-top: 25px; flex-wrap: wrap;">' +
        '<button class="btn btn-primary" onclick="printInvoiceWindow()" style="display: flex; align-items: center; gap: 8px;">' +
        '<i class="fas fa-print"></i> طباعة' +
        '</button>' +
        '<button class="btn btn-success" onclick="downloadInvoicePDFDirect()" style="display: flex; align-items: center; gap: 8px;">' +
        '<i class="fas fa-file-pdf"></i> PDF' +
        '</button>' +
        '<button class="btn" onclick="downloadInvoiceJPEGDirect()" style="display: flex; align-items: center; gap: 8px; background: #e67e22; color: white;">' +
        '<i class="fas fa-image"></i> JPEG' +
        '</button>' +
        '<button class="btn btn-info" onclick="sendInvoiceWhatsApp(\'' + invoice.invoiceNumber + '\', \'' + invoice.client.phone + '\', ' + invoice.total + ')" style="display: flex; align-items: center; gap: 8px;">' +
        '<i class="fab fa-whatsapp"></i> واتساب' +
        '</button>' +
        '<button class="btn btn-secondary" onclick="this.parentElement.parentElement.style.display=\'none\'" style="display: flex; align-items: center; gap: 8px;">' +
        '<i class="fas fa-times"></i> إغلاق' +
        '</button>' +
        '</div>' +
        '</div>';

    modal.style.display = 'flex';
    window.currentInvoice = invoice;

    // توليد QR Code بعد رسم الصفحة
    setTimeout(function() {
        const qrContainer = document.getElementById('invoice-qr');
        if (qrContainer && qrContainer.children.length === 0) {
            try {
                new QRCode(qrContainer, {
                    text: 'Invoice: ' + invoice.invoiceNumber + '|Client: ' + invoice.client.name + '|Amount: ' + invoice.total + '|Date: ' + invoice.date,
                    width: 130,
                    height: 130,
                    colorDark: '#0f172a',
                    colorLight: '#ffffff',
                    correctLevel: QRCode.CorrectLevel.H
                });
            } catch (e) {
                console.log('QR Code generation failed');
            }
        }
    }, 100);
}

// ارسال الفاتورة على الواتساب
function sendInvoiceWhatsApp(invoiceNumber, clientPhone, totalAmount) {
    if (!clientPhone) {
        alert('رقم هاتف العميل غير موجود');
        return;
    }

    let phone = clientPhone.replace(/^0/, '2');
    
    const invoiceDetails = window.currentInvoice;
    let itemsList = invoiceDetails.items.map(item => 
        item.name + ' x' + item.quantity + ' = ' + item.total.toFixed(2) + ' ج.م'
    ).join('%0A');

    let message = 'فاتورة من متجر مشالى%0A%0A';
    message += 'رقم الفاتورة: ' + invoiceNumber + '%0A';
    message += 'العميل: ' + invoiceDetails.client.name + '%0A%0A';
    message += 'البيانات:%0A' + itemsList + '%0A%0A';
    message += 'الملخص المالي:%0A';
    message += 'الاجمالي الفرعي: ' + invoiceDetails.subtotal.toFixed(2) + ' ج.م%0A';
    if (invoiceDetails.discountRate > 0) {
        message += 'الخصم (' + invoiceDetails.discountRate + '%): -' + invoiceDetails.discount.toFixed(2) + ' ج.م%0A';
    }
    if (invoiceDetails.feesRate > 0) {
        message += 'الرسوم (' + invoiceDetails.feesRate + '%): +' + invoiceDetails.fees.toFixed(2) + ' ج.م%0A';
    }
    message += 'الضريبة (' + invoiceDetails.taxRate + '%): ' + invoiceDetails.tax.toFixed(2) + ' ج.م%0A%0A';
    message += 'المجموع النهائي: ' + invoiceDetails.total.toFixed(2) + ' ج.م%0A%0A';
    message += 'شكرا لتعاملكم معنا';

    const whatsappURL = 'https://wa.me/' + phone + '?text=' + message;
    window.open(whatsappURL, '_blank');
}


// طباعة الفاتورة
function printInvoice(invoiceId) {
    const invoice = invoices.find(inv => inv.id === invoiceId);
    if (!invoice) return;
    displayInvoiceModal(invoice);
    setTimeout(() => printInvoiceWindow(), 500);
}

function printInvoiceWindow() {
    window.print();
}

// تحميل الفاتورة كـ PDF
function downloadInvoicePDF(invoiceId) {
    const invoice = invoices.find(inv => inv.id === invoiceId);
    if (!invoice) return;
    displayInvoiceModal(invoice);
    setTimeout(() => downloadInvoicePDFDirect(), 500);
}

function downloadInvoicePDFDirect() {
    const content = document.getElementById('invoice-content');
    if (!content) return;

    html2canvas(content, {
        scale: 2,
        useCORS: true
    }).then(canvas => {
        const imgData = canvas.toDataURL('image/png');
        const pdf = new jsPDF({
            orientation: 'portrait',
            unit: 'mm',
            format: 'a4'
        });

        const imgWidth = 210;
        const imgHeight = (canvas.height * imgWidth) / canvas.width;

        pdf.addImage(imgData, 'PNG', 0, 0, imgWidth, imgHeight);
        pdf.save(window.currentInvoice?.invoiceNumber + '.pdf');
    });
}

// تحميل الفاتورة كـ صورة JPEG
function downloadInvoiceJPEG(invoiceId) {
    const invoice = invoices.find(inv => inv.id === invoiceId);
    if (!invoice) return;
    displayInvoiceModal(invoice);
    setTimeout(() => downloadInvoiceJPEGDirect(), 500);
}

function downloadInvoiceJPEGDirect() {
    const content = document.getElementById('invoice-content');
    if (!content) return;

    html2canvas(content, {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff'
    }).then(canvas => {
        const link = document.createElement('a');
        link.href = canvas.toDataURL('image/jpeg', 0.95);
        link.download = window.currentInvoice?.invoiceNumber + '.jpeg';
        link.click();
    });
}

// تعديل الفاتورة الموجودة
function editInvoice(invoiceId) {
    const invoice = invoices.find(inv => inv.id === invoiceId);
    if (!invoice) {
        alert('لم يتم العثور على الفاتورة');
        return;
    }
    
    // ملء النموذج ببيانات الفاتورة
    document.getElementById('invoice-number').value = invoice.invoiceNumber || '';
    document.getElementById('invoice-date').value = invoice.date || '';
    document.getElementById('invoice-client-name').value = invoice.client.name || '';
    document.getElementById('invoice-client-phone').value = invoice.client.phone || '';
    document.getElementById('invoice-client-email').value = invoice.client.email || '';
    document.getElementById('invoice-client-address').value = invoice.client.address || '';
    document.getElementById('invoice-tax-number').value = invoice.taxNumber || '';
    document.getElementById('invoice-tax-rate').value = invoice.taxRate || '14';
    document.getElementById('invoice-discount').value = invoice.discountRate || '0';
    document.getElementById('invoice-fees').value = invoice.feesRate || '0';
    document.getElementById('invoice-notes').value = invoice.notes || '';
    
    // مسح البنود القديمة
    const container = document.getElementById('invoice-items-container');
    container.innerHTML = '';
    
    // إضافة بنود الفاتورة
    if (invoice.items && invoice.items.length > 0) {
        invoice.items.forEach(item => {
            const itemRow = document.createElement('div');
            itemRow.className = 'invoice-item-row';
            itemRow.style.cssText = 'display: grid; grid-template-columns: 2fr 1fr 1fr 1fr auto; gap: 10px; margin-bottom: 10px; align-items: end;';
            
            itemRow.innerHTML = `
                <div class="form-group">
                    <input type="text" class="item-name" value="${item.name || ''}" placeholder="مثال: هارد SSD">
                </div>
                <div class="form-group">
                    <input type="number" class="item-quantity" value="${item.quantity || 1}" min="1" oninput="updateInvoiceItemTotal(this)" onchange="updateInvoiceItemTotal(this)">
                </div>
                <div class="form-group">
                    <input type="number" class="item-price" value="${item.price || 0}" placeholder="0" oninput="updateInvoiceItemTotal(this)" onchange="updateInvoiceItemTotal(this)">
                </div>
                <div class="form-group">
                    <input type="number" class="item-total" value="${item.total || 0}" readonly style="background: #f0f0f0;">
                </div>
                <button type="button" class="btn btn-danger btn-small" onclick="removeInvoiceItem(this)">حذف</button>
            `;
            
            container.appendChild(itemRow);
        });
    } else {
        addInvoiceItem();
    }
    
    // تحديث الإجماليات
    updateInvoiceTotals();
    
    // تعيين معرف الفاتورة للتعديل
    window.editingInvoiceId = invoiceId;
    
    // تغيير نص الزر
    const submitBtn = document.querySelector('button[onclick="createInvoice()"]');
    if (submitBtn) {
        submitBtn.textContent = '✏️ حفظ التعديلات';
        submitBtn.style.background = '#3498db';
    }
    
    // التمرير إلى نموذج الفاتورة
    document.querySelector('a[href="#invoices"]').click();
    setTimeout(() => {
        document.getElementById('invoice-number').focus();
    }, 200);
}

// حذف الفاتورة
function deleteInvoice(invoiceId) {
    if (!confirm('هل أنت متأكد من حذف هذه الفاتورة؟')) return;
    
    invoices = invoices.filter(inv => inv.id !== invoiceId);
    localStorage.setItem('storeInvoices', JSON.stringify(invoices));
    displayInvoicesList();
    alert('✅ تم حذف الفاتورة بنجاح');
}

// تحديث قائمة الفواتير عند تحميل صفحة الفاتورة
function initInvoiceTab() {
    // تعيين تاريخ اليوم الحالي
    const today = new Date().toISOString().split('T')[0];
    const dateInput = document.getElementById('invoice-date');
    if (dateInput && !dateInput.value) {
        dateInput.value = today;
    }

    // عرض قائمة الفواتير
    displayInvoicesList();

    // إضافة بند واحد فارغ في البداية
    const container = document.getElementById('invoice-items-container');
    if (container && container.children.length === 0) {
        addInvoiceItem();
    }
    
    // تحديث الإجماليات
    updateInvoiceTotals();
}

// استدعاء التهيئة عند تحميل الصفحة
document.addEventListener('DOMContentLoaded', init, {once: true});

// ==========================================
// 🎓 نظام الأكاديمية (Academy System)
// ==========================================

// متغير لتتبع الفيديو الحالي المفتوح
let currentAcademyVideoId = null;
let currentAcademyCategory = 'الكل'; // لتتبع القسم الحالي
let currentAcademyLibraryFilter = 'all';
let academyYouTubePlayer = null;
let academyYouTubeProgressTimer = null;
let academyPlayerSession = 0;

const ACADEMY_PROGRESS_KEY = 'academyVideoProgress';
const ACADEMY_FAVORITES_KEY = 'academyVideoFavorites';
const ACADEMY_COMPLETED_KEY = 'academyCompletedVideos';

function getAcademyProgress() {
    return JSON.parse(localStorage.getItem(ACADEMY_PROGRESS_KEY) || '{}');
}

function getAcademyFavorites() {
    return JSON.parse(localStorage.getItem(ACADEMY_FAVORITES_KEY) || '[]').map(String);
}

function getAcademyCompletedVideos() {
    return JSON.parse(localStorage.getItem(ACADEMY_COMPLETED_KEY) || '[]').map(String);
}

function escapeAcademyHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, character => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
}

function toggleAcademyFavorite(id) {
    const key = String(id);
    const favorites = getAcademyFavorites();
    const nextFavorites = favorites.includes(key)
        ? favorites.filter(favoriteId => favoriteId !== key)
        : [...favorites, key];
    localStorage.setItem(ACADEMY_FAVORITES_KEY, JSON.stringify(nextFavorites));
    applyAcademyFilters();
    setupAcademyCategoryScrolling();
}

// --- نظام النقاط والمستويات ---
const ACADEMY_LEVELS = {
    'مبتدئ': { points: 0, next: 100 },
    'متعلم': { points: 100, next: 500 },
    'خبير': { points: 500, next: 1500 },
    'محترف': { points: 1500, next: 5000 },
    'أسطورة': { points: 5000, next: Infinity }
};

// تحميل إعدادات النقاط من لوحة التحكم أو استخدام الافتراضي
const savedPoints = JSON.parse(localStorage.getItem('storeAcademySettings')) || {};
const ACADEMY_POINTS = {
    WATCH: savedPoints.WATCH || 15,
    LIKE_VIDEO: savedPoints.LIKE_VIDEO || 5,
    COMMENT: savedPoints.COMMENT || 10
};

function getAcademyUser() {
    let user = JSON.parse(localStorage.getItem('academyUser'));
    if (!user) {
        user = { name: 'زائر', points: 0, level: 'مبتدئ', watchedVideos: [] };
        localStorage.setItem('academyUser', JSON.stringify(user));
    }
    return user;
}

function saveAcademyUser(user) { localStorage.setItem('academyUser', JSON.stringify(user)); }

function changeUsername() {
    const user = getAcademyUser();
    const newName = prompt("أدخل اسمك الجديد:", user.name);

    if (newName && newName.trim() !== "" && newName.trim().length <= 20) {
        user.name = newName.trim();
        saveAcademyUser(user);
        updateAcademyProfileUI();
        showAcademyNotification(`✅ تم تغيير اسمك إلى "${user.name}"`, 'success');
    } else if (newName !== null) {
        alert("الاسم غير صالح. يجب ألا يكون فارغاً وألا يتجاوز 20 حرفاً.");
    }
}

const ACADEMY_PAID_ACCESS_KEY = 'academyPaidAccess';

function normalizeAcademyAccessCode(code) {
    return String(code || '').trim().toUpperCase();
}

function parseAcademyCodeExpiry(value) {
    const raw = String(value || '').trim();
    if (!raw) return null;
    const isoMatch = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
    if (isoMatch) {
        const date = new Date(
            Number(isoMatch[1]),
            Number(isoMatch[2]) - 1,
            Number(isoMatch[3]),
            Number(isoMatch[4] || 23),
            Number(isoMatch[5] || 59),
            Number(isoMatch[6] || 59),
            999
        );
        return Number.isFinite(date.getTime()) ? date.getTime() : null;
    }
    const dayMonthYear = raw.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})(?:[ T](\d{1,2}):(\d{1,2}))?/);
    if (dayMonthYear) {
        const date = new Date(
            Number(dayMonthYear[3]),
            Number(dayMonthYear[2]) - 1,
            Number(dayMonthYear[1]),
            Number(dayMonthYear[4] || 23),
            Number(dayMonthYear[5] || 59),
            59,
            999
        );
        return Number.isFinite(date.getTime()) ? date.getTime() : null;
    }
    const date = new Date(raw);
    return Number.isFinite(date.getTime()) ? date.getTime() : null;
}

function getAcademyCodeExpiry(item) {
    const fixedExpiry = parseAcademyCodeExpiry(item.expiryDate);
    return fixedExpiry;
}

function getAcademyCodeStart(item) {
    return parseAcademyCodeExpiry(item.validFrom);
}

function academyCodeCoversVideo(item, video) {
    if (!item || !video) return true;
    const scope = Array.isArray(item.videoScope) ? item.videoScope.map(String) : [];
    if (scope.length) {
        const allScope = scope.some(value =>
            ['الكل', 'كل الفيديوهات', 'كل الفيديو', 'all', '*'].includes(value.trim().toLowerCase())
        );
        if (allScope) return true;
        const videoId = String(video.id);
        const videoTitle = String(video.title || '').trim();
        return scope.some(value =>
            value === videoId
            || value === videoTitle
            || value.toLowerCase() === videoTitle.toLowerCase()
        );
    }
    const requiredCodes = Array.isArray(video.requiredCodes)
        ? video.requiredCodes.map(code => normalizeAcademyAccessCode(code))
        : [];
    if (!requiredCodes.length) return true;
    return requiredCodes.includes(normalizeAcademyAccessCode(item.code));
}

function getAcademyPaidAccessHistory() {
    return JSON.parse(localStorage.getItem(ACADEMY_PAID_ACCESS_KEY) || '{}');
}

function hasActiveAcademyPaidAccess(video = null) {
    const accessHistory = getAcademyPaidAccessHistory();
    const codes = JSON.parse(localStorage.getItem('academyAccessCodes') || '[]');
    return codes.some(item => {
        const access = accessHistory[normalizeAcademyAccessCode(item.code)];
        if (item.active === false || !access || !Number.isFinite(Number(access.expiresAt))) return false;
        if (video && !academyCodeCoversVideo(item, video)) return false;
        const validFrom = getAcademyCodeStart(item);
        if (validFrom && Date.now() < validFrom) return false;
        const fixedExpiry = getAcademyCodeExpiry(item);
        if (fixedExpiry && Date.now() >= fixedExpiry) return false;
        return Date.now() < Number(access.expiresAt);
    });
}

function activateAcademyPaidAccess(video = null) {
    if (hasActiveAcademyPaidAccess(video)) return true;

    const accessCodes = JSON.parse(localStorage.getItem('academyAccessCodes') || '[]');
    const activeCodes = accessCodes.filter(item => item.active !== false
        && item.code
        && (Number(item.durationDays) > 0 || getAcademyCodeExpiry(item))
        && (!video || academyCodeCoversVideo(item, video)));
    if (!activeCodes.length) {
        alert('الفيديوهات المدفوعة غير مفعّلة حالياً. أضف كوداً فعالاً في ورقة Codes بملف Excel.');
        return false;
    }

    const enteredCode = normalizeAcademyAccessCode(prompt('أدخل كود تشغيل الفيديوهات المدفوعة:'));
    if (!enteredCode) return false;

    const matchingCode = activeCodes.find(item => normalizeAcademyAccessCode(item.code) === enteredCode);
    if (!matchingCode) {
        alert('الكود غير صحيح أو غير فعال.');
        return false;
    }
    const fixedExpiry = getAcademyCodeExpiry(matchingCode);
    const validFrom = getAcademyCodeStart(matchingCode);
    if (validFrom && Date.now() < validFrom) {
        alert(`لا يبدأ هذا الكود قبل ${new Date(validFrom).toLocaleString('ar-EG')}.`);
        return false;
    }
    if (fixedExpiry && Date.now() >= fixedExpiry) {
        alert('انتهت صلاحية هذا الكود في تاريخ الإكسيل المحدد.');
        return false;
    }

    const accessHistory = getAcademyPaidAccessHistory();
    const previousAccess = accessHistory[enteredCode];
    if (previousAccess) {
        if (Number.isFinite(Number(previousAccess.expiresAt)) && Date.now() < Number(previousAccess.expiresAt)) {
            return true;
        }
        alert('انتهت مدة استخدام هذا الكود على هذا الجهاز. أضف كوداً جديداً في ورقة Codes.');
        return false;
    }

    const activatedAt = Date.now();
    const durationExpiry = Number(matchingCode.durationDays) > 0
        ? activatedAt + Math.floor(Number(matchingCode.durationDays)) * 24 * 60 * 60 * 1000
        : null;
    const expiresAt = fixedExpiry && durationExpiry
        ? Math.min(fixedExpiry, durationExpiry)
        : fixedExpiry || durationExpiry;
    accessHistory[enteredCode] = {
        activatedAt,
        expiresAt
    };
    localStorage.setItem(ACADEMY_PAID_ACCESS_KEY, JSON.stringify(accessHistory));
    showAcademyNotification(
        `تم تفعيل الفيديوهات المدفوعة حتى ${new Date(expiresAt).toLocaleDateString('ar-EG')}`,
        'success'
    );
    return true;
}

function updateAcademyReelsQuickLinkVisibility() {
    const link = document.getElementById('academy-reels-quick-link');
    if (!link) return;

    const isDesktopBrowser = window.matchMedia('(min-width: 769px) and (hover: hover) and (pointer: fine)').matches;
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    const isNativeApp = Boolean(window.__TAURI__ || window.__TAURI_INTERNALS__)
        || /(^|\.)tauri\.localhost$/i.test(window.location.hostname)
        || window.location.protocol === 'tauri:';
    link.hidden = !isDesktopBrowser || isStandalone || isNativeApp;
}

function initAcademyPage() {
    const grid = document.getElementById('academy-grid');
    if(!grid) return; // لسنا في صفحة الأكاديمية
    updateAcademyReelsQuickLinkVisibility();
    window.addEventListener('resize', updateAcademyReelsQuickLinkVisibility, { passive: true });

    // عرض تأثير التحميل (Skeleton)
    grid.innerHTML = Array(8).fill(0).map(() => `
        <div class="skeleton-video">
            <div class="skeleton-vid-top"></div>
            <div class="skeleton-vid-bot">
                <div class="skeleton-line" style="width:70%"></div>
                <div class="skeleton-line" style="width:40%"></div>
            </div>
        </div>
    `).join('');

    const videos = JSON.parse(localStorage.getItem('academyVideos')) || [];
    const catsContainer = document.getElementById('academy-cats');
    const videoTracks = JSON.parse(localStorage.getItem('academyVideoTracks') || '[]');

    const tracks = videoTracks.length
        ? [{name: 'الكل', description: 'كل الدروس والفيديوهات', image: 'images/default.svg', icon: 'fas fa-layer-group'}, ...videoTracks]
        : [{name: 'الكل', description: 'كل الدروس والفيديوهات', image: 'images/default.svg', icon: 'fas fa-layer-group'},
            ...[...new Set(videos.map(video => String(video.track || video.category || '').trim()).filter(Boolean))]
                .map(name => ({name, description: '', image: '', icon: 'fas fa-play-circle'}))];
    const allVideosFilter = document.querySelector('#academy-library-filter option[value="all"]');
    if (allVideosFilter) allVideosFilter.textContent = `كل الفيديوهات (${videos.length.toLocaleString('ar-EG')})`;
    if(catsContainer) {
        catsContainer.innerHTML = tracks.map(track => {
            const count = track.name === 'الكل'
                ? videos.length
                : videos.filter(video => String(video.track || video.category || '').trim() === track.name).length;
            const imageUrl = track.image ? getCampaignUrl(track.image) : '';
            const imageHTML = imageUrl
                ? `<img src="${escapeAcademyHtml(imageUrl)}" alt="" loading="lazy">`
                : `<i class="${escapeAcademyHtml(track.icon || 'fas fa-book-open')}" aria-hidden="true"></i>`;
            const encodedTrack = encodeURIComponent(track.name);
            return `<button type="button" class="academy-category-chip ${track.name === 'الكل' ? 'active' : ''}" data-track="${escapeAcademyHtml(track.name)}" onclick="filterAcademyTrack('${encodedTrack}', this)" aria-pressed="${track.name === 'الكل'}">
                ${imageHTML}
                <span class="academy-category-chip-copy"><strong>${escapeAcademyHtml(track.name === 'الكل' ? 'كل الفيديوهات' : track.name)}</strong><span>${count.toLocaleString('ar-EG')}</span></span>
            </button>`;
        }).join('');
    }

    applyAcademyFilters();
    setupAcademyCategoryScrolling();
}

function addPoints(pointsToAdd, reason) {
    const user = getAcademyUser();
    user.points += pointsToAdd;

    // Check for level up
    const currentLevelInfo = ACADEMY_LEVELS[user.level];
    if (user.points >= currentLevelInfo.next) {
        for (const levelName in ACADEMY_LEVELS) {
            if (user.points >= ACADEMY_LEVELS[levelName].points) {
                user.level = levelName;
            }
        }
        showAcademyNotification(`🎉 ترقية! لقد وصلت إلى مستوى ${user.level}`, 'level-up');
    } else {
        showAcademyNotification(`+${pointsToAdd} نقطة | ${reason}`, 'points');
    }

    saveAcademyUser(user);
    updateAcademyProfileUI();
}

function showAcademyNotification(message, type) {
    const notif = document.createElement('div');
    notif.className = `academy-notification ${type}`;
    notif.innerHTML = message;
    document.body.appendChild(notif);
    setTimeout(() => {
        notif.remove();
    }, 4000);
}

function updateAcademyProfileUI() {
    // سيتم ملء هذه الدالة لاحقاً
}


function renderVideos(list) {
    const grid = document.getElementById('academy-grid');
    if(!grid) return;

    const resultsCount = document.getElementById('academy-results-count');
    if (resultsCount) resultsCount.textContent = `${list.length.toLocaleString('ar-EG')} فيديو`;

    if(list.length === 0) {
        const emptyMessage = currentAcademyLibraryFilter === 'favorites'
            ? 'لم تضف فيديوهات إلى المفضلة بعد'
            : currentAcademyLibraryFilter === 'continue'
                ? 'لا توجد فيديوهات متبقية للمتابعة'
                : currentAcademyLibraryFilter === 'completed'
                    ? 'لم تكمل مشاهدة أي فيديو بعد'
                    : 'ترقبوا المزيد من المحتوى قريباً!';
        grid.innerHTML = `<div style="grid-column:1/-1; text-align:center; padding:50px; color:var(--text-light);">
            <i class="fas fa-video-slash fa-3x" style="margin-bottom:15px; opacity:0.5;"></i>
            <h3>${currentAcademyLibraryFilter === 'all' ? 'لا توجد دروس حالياً' : 'لا توجد نتائج'}</h3>
            <p>${emptyMessage}</p>
        </div>`;
        return;
    }

    const progressByVideo = getAcademyProgress();
    const favorites = new Set(getAcademyFavorites());
    const completedVideos = new Set(getAcademyCompletedVideos());
    grid.innerHTML = list.map(v => {
        const isLocked = v.type === 'locked';
        const durationHTML = v.duration ? `<span class="video-duration">${escapeAcademyHtml(v.duration)}</span>` : '';
        const id = String(v.id);
        const encodedId = encodeURIComponent(id);
        const completed = completedVideos.has(id);
        const progress = progressByVideo[id];
        const percent = completed ? 100 : (progress && Number.isFinite(Number(progress.percent))
            ? Math.max(0, Math.min(99, Math.round(Number(progress.percent))))
            : 0);
        const isFavorite = favorites.has(id);
        const thumbnail = String(v.image || '').trim();
        const resumeButton = percent > 0 && !completed
            ? `<button class="video-btn video-resume-btn" type="button" data-video-action="resume" data-video-id="${encodedId}"><i class="fas fa-play"></i> متابعة المشاهدة (${percent}٪)</button>`
            : `<button class="video-btn" type="button" data-video-action="play" data-video-id="${encodedId}">${isLocked ? '<i class="fas fa-key"></i> أدخل الكود للمشاهدة' : '<i class="fas fa-play-circle"></i> مشاهدة الآن'}</button>`;
        return `
        <div class="video-card ${isLocked ? 'locked' : ''}" data-video-id="${encodedId}">
            <div class="video-thumbnail">
                <img src="${escapeAcademyHtml(thumbnail || 'https://img.freepik.com/free-vector/online-tutorials-concept_52683-37480.jpg')}" alt="${escapeAcademyHtml(v.title)}" loading="lazy">
                ${durationHTML}
                <button class="video-favorite-btn ${isFavorite ? 'active' : ''}" type="button" data-video-action="favorite" data-video-id="${encodedId}" aria-label="${isFavorite ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة'}" aria-pressed="${isFavorite}">
                    <i class="${isFavorite ? 'fas' : 'far'} fa-heart"></i>
                </button>
                ${completed ? '<span class="video-completed-badge"><i class="fas fa-check-circle"></i> تمت المشاهدة</span>' : ''}
                ${percent > 0 ? `<div class="video-card-progress" role="progressbar" aria-label="نسبة المشاهدة" aria-valuenow="${percent}" aria-valuemin="0" aria-valuemax="100"><span style="width:${percent}%"></span></div>` : ''}
                <div class="play-icon-overlay"><i class="fas ${isLocked ? 'fa-lock' : 'fa-play'}"></i></div>
            </div>
            <div class="video-content">
                <div class="video-meta">
                    <span class="video-cat">${escapeAcademyHtml(v.category || 'عام')}</span>
                    <span style="font-size:0.7rem; opacity:0.7;"><i class="far fa-eye"></i> ${escapeAcademyHtml(v.views || 0)}</span>
                    <span class="video-status" style="color:${isLocked ? '#e74c3c' : '#27ae60'}">
                        <i class="fas ${isLocked ? 'fa-lock' : 'fa-unlock'}"></i> ${isLocked ? 'يتطلب كوداً' : 'مجاني'}
                    </span>
                </div>
                <h3 class="video-title">${escapeAcademyHtml(v.title)}</h3>
                ${resumeButton}
            </div>
        </div>
        `;
    }).join('');

    grid.querySelectorAll('.video-card').forEach(card => {
        card.addEventListener('click', event => {
            const actionButton = event.target.closest('[data-video-action]');
            const id = decodeURIComponent(card.dataset.videoId || '');
            if (actionButton) {
                event.stopPropagation();
                if (actionButton.dataset.videoAction === 'favorite') toggleAcademyFavorite(id);
                else playVideo(id, actionButton.dataset.videoAction === 'resume');
                return;
            }
            playVideo(id);
        });
    });
}

function filterAcademy(cat, btn) {
    document.querySelectorAll('.cat-btn-chip').forEach(button => {
        button.classList.remove('active');
        button.setAttribute('aria-pressed', 'false');
    });
    btn.classList.add('active');
    btn.setAttribute('aria-pressed', 'true');
    currentAcademyCategory = cat;
    document.querySelectorAll('.academy-track-card').forEach(card => card.classList.remove('active'));
    document.querySelectorAll('.academy-track-card').forEach(card => {
        if (card.dataset.track === cat) card.classList.add('active');
    });
    applyAcademyFilters();
}

function filterAcademyTrack(encodedTrack, btn) {
    const track = decodeURIComponent(encodedTrack || 'الكل');
    document.querySelectorAll('.academy-track-card').forEach(button => {
        button.classList.remove('active');
        button.setAttribute('aria-pressed', 'false');
    });
    if (btn) {
        btn.classList.add('active');
        btn.setAttribute('aria-pressed', 'true');
    }
    currentAcademyCategory = track;
    applyAcademyFilters();
}

function searchAcademy() {
    applyAcademyFilters();
}

function sortAcademyVideos() {
    applyAcademyFilters();
}

function scrollAcademyCategories(direction) {
    const categories = document.getElementById('academy-cats');
    if (!categories) return;
    const distance = Math.max(240, Math.round(categories.clientWidth * 0.75));
    categories.scrollBy({
        left: -direction * distance,
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
    });
}

function setupAcademyCategoryScrolling() {
    const categories = document.getElementById('academy-cats');
    if (!categories || categories.dataset.wheelScrolling === 'true') return;
    categories.dataset.wheelScrolling = 'true';
    categories.addEventListener('wheel', event => {
        if (categories.scrollWidth <= categories.clientWidth) return;
        if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
            event.preventDefault();
            categories.scrollBy({left: -event.deltaY, behavior: 'auto'});
        }
    }, {passive: false});
}

// دالة مركزية لتطبيق كل الفلاتر (بحث + قسم + ترتيب)
function applyAcademyFilters() {
    let videos = JSON.parse(localStorage.getItem('academyVideos')) || [];
    const searchInput = document.getElementById('academy-search');
    const sortInput = document.getElementById('academy-sort');
    const libraryFilter = document.getElementById('academy-library-filter');
    const term = searchInput ? normalizeSearchText(searchInput.value) : '';
    const sortType = sortInput ? sortInput.value : 'newest';
    currentAcademyLibraryFilter = libraryFilter ? libraryFilter.value : 'all';

    // 1. فلترة القسم
    if (currentAcademyCategory !== 'الكل') {
        videos = videos.filter(v => String(v.track || v.category || '').trim() === currentAcademyCategory
            || v.category === currentAcademyCategory);
    }

    // 2. فلترة مكتبة المستخدم
    if (currentAcademyLibraryFilter === 'favorites') {
        const favorites = new Set(getAcademyFavorites());
        videos = videos.filter(v => favorites.has(String(v.id)));
    } else if (currentAcademyLibraryFilter === 'continue') {
        const progress = getAcademyProgress();
        const completed = new Set(getAcademyCompletedVideos());
        videos = videos.filter(v => Number(progress[String(v.id)] && progress[String(v.id)].currentTime) > 0
            && !completed.has(String(v.id)));
    } else if (currentAcademyLibraryFilter === 'completed') {
        const completed = new Set(getAcademyCompletedVideos());
        videos = videos.filter(v => completed.has(String(v.id)));
    }

    // 3. فلترة البحث
    if (term) {
        videos = videos.filter(video => normalizeSearchText(`${video.title || ''} ${video.category || ''} ${video.track || ''}`).includes(term));
    }

    // 4. الترتيب
    videos.sort((a, b) => {
        if (sortType === 'newest') return b.id - a.id; // الأحدث (بناءً على ID/Timestamp)
        if (sortType === 'oldest') return a.id - b.id;
        if (sortType === 'most_viewed') return (b.views || 0) - (a.views || 0);
        if (sortType === 'most_liked') return (b.likes || 0) - (a.likes || 0);
        return 0;
    });

    renderVideos(videos);
}

function saveAcademyVideoProgress(id, currentTime, duration) {
    const key = String(id);
    if (getAcademyCompletedVideos().includes(key)) return;
    const time = Number(currentTime);
    const length = Number(duration);
    if (!Number.isFinite(time) || !Number.isFinite(length) || time < 1 || length <= 0) return;
    const progress = getAcademyProgress();
    progress[key] = {
        currentTime: Math.min(time, length),
        duration: length,
        percent: Math.min(99, Math.max(0, Math.round((time / length) * 100))),
        updatedAt: Date.now()
    };
    localStorage.setItem(ACADEMY_PROGRESS_KEY, JSON.stringify(progress));
}

function completeAcademyVideo(id) {
    const key = String(id);
    const completedVideos = getAcademyCompletedVideos();
    if (completedVideos.includes(key)) return;
    localStorage.setItem(ACADEMY_COMPLETED_KEY, JSON.stringify([...completedVideos, key]));
    const progress = getAcademyProgress();
    delete progress[key];
    localStorage.setItem(ACADEMY_PROGRESS_KEY, JSON.stringify(progress));

    let user = getAcademyUser();
    if (!Array.isArray(user.watchedVideos)) user.watchedVideos = [];
    const alreadyAwarded = user.watchedVideos.some(videoId => String(videoId) === key);
    if (!alreadyAwarded) {
        addPoints(ACADEMY_POINTS.WATCH, 'إكمال مشاهدة درس');
        user = getAcademyUser();
        user.watchedVideos.push(id);
        saveAcademyUser(user);
    }
    showAcademyNotification('✅ تم تسجيل الفيديو كمكتمل', 'success');
    applyAcademyFilters();
}

function saveActiveAcademyVideoProgress() {
    if (!currentAcademyVideoId) return;
    const video = document.getElementById('active-academy-video');
    if (video) {
        saveAcademyVideoProgress(currentAcademyVideoId, video.currentTime, video.duration);
        return;
    }
    if (academyYouTubePlayer && typeof academyYouTubePlayer.getCurrentTime === 'function') {
        saveAcademyVideoProgress(
            currentAcademyVideoId,
            academyYouTubePlayer.getCurrentTime(),
            academyYouTubePlayer.getDuration()
        );
    }
}

function stopAcademyPlayerTracking() {
    if (academyYouTubeProgressTimer) {
        clearInterval(academyYouTubeProgressTimer);
        academyYouTubeProgressTimer = null;
    }
    if (academyYouTubePlayer && typeof academyYouTubePlayer.destroy === 'function') {
        academyYouTubePlayer.destroy();
    }
    academyYouTubePlayer = null;
    academyPlayerSession++;
}

function loadAcademyYouTubeApi() {
    if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
    if (window.academyYouTubeApiPromise) return window.academyYouTubeApiPromise;

    window.academyYouTubeApiPromise = new Promise((resolve, reject) => {
        const previousCallback = window.onYouTubeIframeAPIReady;
        const timeout = setTimeout(() => reject(new Error('انتهت مهلة تحميل مشغل YouTube.')), 15000);
        window.onYouTubeIframeAPIReady = () => {
            if (typeof previousCallback === 'function') previousCallback();
            clearTimeout(timeout);
            resolve(window.YT);
        };
        const script = document.createElement('script');
        script.src = 'https://www.youtube.com/iframe_api';
        script.onerror = () => {
            clearTimeout(timeout);
            reject(new Error('تعذر تحميل مشغل YouTube.'));
        };
        document.head.appendChild(script);
    }).catch(error => {
        window.academyYouTubeApiPromise = null;
        throw error;
    });
    return window.academyYouTubeApiPromise;
}

function renderAcademyVideoTools(video) {
    const section = document.getElementById('academy-video-tools');
    const toolsList = document.getElementById('academy-video-tools-list');
    const productsContainer = document.getElementById('academy-linked-products');
    if (!section || !toolsList || !productsContainer) return;

    const tools = Array.isArray(video.tools) ? video.tools.filter(Boolean) : [];
    toolsList.innerHTML = tools.length
        ? tools.map(tool => `<span class="academy-tool-chip"><i class="fas fa-screwdriver-wrench" aria-hidden="true"></i>${escapeAcademyHtml(tool)}</span>`).join('')
        : 'لا توجد أدوات محددة لهذا الفيديو.';

    const references = Array.isArray(video.linkedProducts) ? video.linkedProducts.filter(Boolean) : [];
    const linkedProducts = references.map(reference => {
        const normalizedReference = String(reference).trim();
        return products.find(product =>
            String(product.id) === normalizedReference
            || String(product.name).trim() === normalizedReference
        );
    }).filter((product, index, list) =>
        product && list.findIndex(item => String(item.id) === String(product.id)) === index
    );

    productsContainer.innerHTML = linkedProducts.length
        ? linkedProducts.map(product => {
            const isOut = product.stock === 'out';
            const image = getProductImageSource(product.image);
            return `<article class="academy-linked-product">
                <img src="${escapeAcademyHtml(image)}" alt="${escapeAcademyHtml(product.name)}" loading="lazy" onerror="this.onerror=null;this.src='images/default.svg'">
                <div class="academy-linked-product-info">
                    <strong>${escapeAcademyHtml(product.name)}</strong>
                    <span>${Number(product.price || 0).toLocaleString('ar-EG')} ${getCurrencyLabel()}</span>
                </div>
                <button type="button" ${isOut ? 'disabled' : ''} onclick="addToCart(${Number.isFinite(Number(product.id)) ? Number(product.id) : JSON.stringify(String(product.id))}, 1, event, false)" aria-label="إضافة ${escapeAcademyHtml(product.name)} إلى السلة">
                    <i class="fas fa-cart-plus" aria-hidden="true"></i>${isOut ? 'غير متوفر' : 'أضف للسلة'}
                </button>
            </article>`;
        }).join('')
        : '<div class="academy-linked-empty">لا توجد منتجات مرتبطة بهذا الفيديو حالياً.</div>';

    section.hidden = tools.length === 0 && linkedProducts.length === 0;
}

function playVideo(id, resumePlayback = false) {
    const videos = JSON.parse(localStorage.getItem('academyVideos')) || [];
    const videoIndex = videos.findIndex(v => String(v.id) === String(id));
    if(videoIndex === -1) return;

    const video = videos[videoIndex];

    if(video.type === 'locked') {
        if (!activateAcademyPaidAccess(video)) return;
    }

    saveActiveAcademyVideoProgress();
    stopAcademyPlayerTracking();
    videos[videoIndex].views = (videos[videoIndex].views || 0) + 1;
    localStorage.setItem('academyVideos', JSON.stringify(videos));
    currentAcademyVideoId = video.id;
    const savedProgress = getAcademyProgress()[String(video.id)];
    const shouldResume = Boolean(resumePlayback && savedProgress && savedProgress.currentTime > 0
        && !getAcademyCompletedVideos().includes(String(video.id)));

    const modal = document.getElementById('video-player-modal');
    const container = document.getElementById('video-frame-container');
    const fullscreenButton = document.getElementById('academy-fullscreen-btn');
    const progressContainer = document.getElementById('video-progress-container');
    const progressBar = document.getElementById('video-progress-bar');
    const attachmentsContainer = document.getElementById('video-attachments-container');
    const notice = document.getElementById('academy-player-notice');
    const playerSession = academyPlayerSession;
    
    // إعادة تعيين الشريط
    if(progressBar) progressBar.style.width = '0%';
    if(progressContainer) progressContainer.style.display = 'none';
    if(attachmentsContainer) attachmentsContainer.innerHTML = '';
    if(notice) {
        notice.textContent = '';
        notice.hidden = true;
    }

    const videoSource = getProductVideoSource(video.url || '');
    let embedCode = '';
    if (videoSource.type === 'youtube') {
        const separator = videoSource.src.includes('?') ? '&' : '?';
        const youtubeOrigin = `${separator}autoplay=1&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`;
        embedCode = `<iframe id="active-academy-youtube" title="فيديو تعليمي" src="${videoSource.src}${youtubeOrigin}" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen" allowfullscreen></iframe>`;
    } else if (videoSource.type === 'file' || videoSource.type === 'link') {
        embedCode = `<video id="active-academy-video" controls autoplay playsinline preload="metadata" style="width:100%; height:100%;"><source src="${videoSource.src}">المتصفح لا يدعم الفيديو.</video>`;
        if(progressContainer && videoSource.type === 'file') progressContainer.style.display = 'block';
    } else {
        embedCode = `<div class="video-unavailable-message">${videoSource.type === 'invalid' ? 'رابط الفيديو غير صالح.' : 'هذا النوع من روابط الفيديو غير مدعوم للمشاهدة داخل الصفحة.'}</div>`;
    }

    container.innerHTML = embedCode;
    if (fullscreenButton) container.appendChild(fullscreenButton);
    modal.style.display = 'flex';
    updateAcademyFullscreenButton();

    // تفعيل شريط التقدم للفيديوهات المباشرة
    const videoPlayer = document.getElementById('active-academy-video');
    if(videoPlayer) {
        if (videoSource.type === 'file' && progressContainer) progressContainer.style.display = 'block';
        let lastProgressSaveAt = 0;
        videoPlayer.addEventListener('loadedmetadata', () => {
            if (shouldResume && Number.isFinite(videoPlayer.duration)) {
                const resumeAt = Math.min(savedProgress.currentTime, Math.max(0, videoPlayer.duration - 2));
                if (resumeAt > 0) videoPlayer.currentTime = resumeAt;
            }
        }, {once: true});
        videoPlayer.addEventListener('timeupdate', () => {
            if (videoSource.type === 'file') {
                if (Date.now() - lastProgressSaveAt >= 5000) {
                    saveAcademyVideoProgress(video.id, videoPlayer.currentTime, videoPlayer.duration);
                    lastProgressSaveAt = Date.now();
                }
                if (Number.isFinite(videoPlayer.duration) && videoPlayer.duration > 0 && progressBar) {
                    progressBar.style.width = `${Math.min(100, (videoPlayer.currentTime / videoPlayer.duration) * 100)}%`;
                }
            }
        });
        videoPlayer.addEventListener('pause', () => saveAcademyVideoProgress(video.id, videoPlayer.currentTime, videoPlayer.duration));
        videoPlayer.addEventListener('ended', () => completeAcademyVideo(video.id));
        videoPlayer.play().catch(error => {
            console.info('التشغيل التلقائي للفيديو غير متاح؛ استخدم زر التشغيل في المشغل.', error);
            if (notice) {
                notice.textContent = 'اضغط زر التشغيل داخل الفيديو لبدء المشاهدة.';
                notice.hidden = false;
            }
        });
        videoPlayer.addEventListener('webkitbeginfullscreen', updateAcademyFullscreenButton);
        videoPlayer.addEventListener('webkitendfullscreen', updateAcademyFullscreenButton);
    }
    const youtubeFrame = document.getElementById('active-academy-youtube');
    if (youtubeFrame && videoSource.type === 'youtube') {
        loadAcademyYouTubeApi().then(YT => {
            if (playerSession !== academyPlayerSession || !youtubeFrame.isConnected) return;
            academyYouTubePlayer = new YT.Player(youtubeFrame, {
                events: {
                    onReady: event => {
                        if (shouldResume) {
                            const duration = event.target.getDuration();
                            const resumeAt = Math.min(savedProgress.currentTime, Math.max(0, duration - 2));
                            if (resumeAt > 0) event.target.seekTo(resumeAt, true);
                        }
                        academyYouTubeProgressTimer = setInterval(saveActiveAcademyVideoProgress, 5000);
                    },
                    onStateChange: event => {
                        if (window.YT && event.data === window.YT.PlayerState.ENDED) {
                            completeAcademyVideo(video.id);
                        } else if (window.YT && event.data === window.YT.PlayerState.PAUSED) {
                            saveActiveAcademyVideoProgress();
                        }
                    }
                }
            });
        }).catch(error => {
            console.warn('تعذر تفعيل متابعة تقدم فيديو YouTube.', error);
            if (notice) {
                notice.textContent = 'قد لا تتوفر متابعة موضع فيديو YouTube حالياً؛ يمكنك مشاهدة الفيديو كالمعتاد.';
                notice.hidden = false;
            }
        });
    }

    // عرض المرفقات
    if(attachmentsContainer && video.attachments && video.attachments.length > 0) {
        attachmentsContainer.innerHTML = video.attachments.map(a => 
            `<a href="${a.url}" target="_blank" class="attachment-btn"><i class="fas fa-download"></i> ${a.name}</a>`
        ).join('');
    }

    renderAcademyVideoTools(video);

    // --- إعداد التفاعلات (لايك وتعليقات) ---
    setupVideoInteractions(video);
}

function updateAcademyFullscreenButton() {
    const button = document.getElementById('academy-fullscreen-btn');
    if (!button) return;
    const isFullscreen = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    const icon = button.querySelector('i');
    if (icon) icon.className = `fas ${isFullscreen ? 'fa-compress' : 'fa-expand'}`;
    button.setAttribute('aria-label', isFullscreen ? 'الخروج من ملء الشاشة' : 'تكبير الفيديو');
    button.title = isFullscreen ? 'الخروج من ملء الشاشة' : 'تكبير الفيديو';
}

function playAcademyIframeVideo(iframe) {
    if (!iframe || !iframe.contentWindow) return;
    const origin = new URL(iframe.src).origin;
    iframe.contentWindow.postMessage(
        JSON.stringify({event: 'command', func: 'playVideo', args: []}),
        origin
    );
}

function toggleAcademyVideoFullscreen() {
    const container = document.getElementById('video-frame-container');
    const video = document.getElementById('active-academy-video');
    const iframe = container ? container.querySelector('iframe') : null;
    const notice = document.getElementById('academy-player-notice');
    if (!container) return;
    if (notice) {
        notice.textContent = '';
        notice.hidden = true;
    }

    const isFullscreen = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    if (isFullscreen) {
        const exitFullscreen = document.exitFullscreen || document.webkitExitFullscreen;
        if (exitFullscreen) {
            const result = exitFullscreen.call(document);
            if (result && typeof result.catch === 'function') {
                result.catch(error => console.warn('تعذر الخروج من وضع ملء الشاشة.', error));
            }
        }
        return;
    }

    try {
        if (video && typeof video.webkitEnterFullscreen === 'function') {
            video.play().catch(error => console.info('التشغيل التلقائي للفيديو غير متاح.', error));
            video.webkitEnterFullscreen();
            return;
        }

        const fullscreenTarget = container;
        const enterFullscreen = fullscreenTarget.requestFullscreen || fullscreenTarget.webkitRequestFullscreen;
        if (enterFullscreen) {
            const result = enterFullscreen.call(fullscreenTarget);
            if (result && typeof result.catch === 'function') {
                result.catch(error => {
                    console.warn('تعذر فتح الفيديو في وضع ملء الشاشة.', error);
                    if (notice) {
                        notice.textContent = iframe
                            ? 'استخدم زر ملء الشاشة داخل مشغل YouTube على هذا الجهاز.'
                            : 'تعذر تفعيل ملء الشاشة؛ استخدم زر التكبير في عناصر تحكم الفيديو.';
                        notice.hidden = false;
                    }
                });
            }
            if (iframe) playAcademyIframeVideo(iframe);
        } else {
            console.warn('وضع ملء الشاشة غير مدعوم في هذا المتصفح.');
            if (iframe) playAcademyIframeVideo(iframe);
            if (notice) {
                notice.textContent = iframe
                    ? 'استخدم زر ملء الشاشة داخل مشغل YouTube على هذا الجهاز.'
                    : 'وضع ملء الشاشة غير مدعوم في هذا المتصفح.';
                notice.hidden = false;
            }
        }

        if (video) {
            video.play().catch(error => console.info('التشغيل التلقائي للفيديو غير متاح.', error));
        }
    } catch (error) {
        console.warn('تعذر فتح الفيديو في وضع ملء الشاشة.', error);
        if (notice) {
            notice.textContent = iframe
                ? 'استخدم زر ملء الشاشة داخل مشغل YouTube على هذا الجهاز.'
                : 'تعذر تفعيل ملء الشاشة؛ استخدم زر التكبير في عناصر تحكم الفيديو.';
            notice.hidden = false;
        }
    }
}

document.addEventListener('fullscreenchange', updateAcademyFullscreenButton);
document.addEventListener('webkitfullscreenchange', updateAcademyFullscreenButton);

function updateAcademyProfileUI() {
    const user = getAcademyUser();
    const levelInfo = ACADEMY_LEVELS[user.level];
    
    document.getElementById('profile-username').innerText = user.name;
    document.getElementById('profile-level').innerText = user.level;

    if (levelInfo.next !== Infinity) {
        const pointsInLevel = user.points - levelInfo.points;
        const pointsForNextLevel = levelInfo.next - levelInfo.points;
        const progressPercent = (pointsInLevel / pointsForNextLevel) * 100;
        
        document.getElementById('profile-points').innerText = `${user.points} / ${levelInfo.next} نقطة`;
        document.getElementById('profile-progress').style.width = `${Math.min(progressPercent, 100)}%`;
    } else {
        // Max level
        document.getElementById('profile-points').innerText = `${user.points} نقطة`;
        document.getElementById('profile-progress').style.width = '100%';
    }
}

function setupVideoInteractions(video) {
    // 1. إعداد زر اللايك
    const likeBtn = document.getElementById('video-like-btn');
    const likeCount = document.getElementById('video-like-count');
    
    // التحقق مما إذا كان المستخدم قد أعجب بالفيديو سابقاً
    const userLikes = JSON.parse(localStorage.getItem('userLikes')) || [];
    const isLiked = userLikes.includes(video.id);
    
    if(isLiked) {
        likeBtn.classList.add('active');
        likeBtn.innerHTML = `<i class="fas fa-thumbs-up"></i> <span id="video-like-count">${video.likes || 0}</span> أعجبني`;
    } else {
        likeBtn.classList.remove('active');
        likeBtn.innerHTML = `<i class="far fa-thumbs-up"></i> <span id="video-like-count">${video.likes || 0}</span> أعجبني`;
    }

    // 2. إعداد زر الديسلايك (Dislike)
    const dislikeBtn = document.getElementById('video-dislike-btn');
    const userDislikes = JSON.parse(localStorage.getItem('userDislikes')) || [];
    const isDisliked = userDislikes.includes(video.id);
    
    if(isDisliked) {
        dislikeBtn.classList.add('active', 'dislike-active');
        dislikeBtn.innerHTML = `<i class="fas fa-thumbs-down"></i> <span id="video-dislike-count">${video.dislikes || 0}</span> لم يعجبني`;
    } else {
        dislikeBtn.classList.remove('active', 'dislike-active');
        dislikeBtn.innerHTML = `<i class="far fa-thumbs-down"></i> <span id="video-dislike-count">${video.dislikes || 0}</span> لم يعجبني`;
    }

    // 3. عرض التعليقات
    renderCommentsList(video.comments || []);

    // 4. تحديث واجهة المستخدم لملف النقاط
    updateAcademyProfileUI();
}

function toggleVideoLike() {
    if(!currentAcademyVideoId) return;
    
    const videos = JSON.parse(localStorage.getItem('academyVideos')) || [];
    const videoIndex = videos.findIndex(v => v.id === currentAcademyVideoId);
    if(videoIndex === -1) return;
    
    let userLikes = JSON.parse(localStorage.getItem('userLikes')) || [];
    let userDislikes = JSON.parse(localStorage.getItem('userDislikes')) || [];
    const wasLiked = userLikes.includes(currentAcademyVideoId); // Check state before toggle
    const likeBtn = document.getElementById('video-like-btn');
    const dislikeBtn = document.getElementById('video-dislike-btn');
    
    // إذا كان المستخدم قد ضغط dislike سابقاً، نقوم بإزالته أولاً
    if(userDislikes.includes(currentAcademyVideoId)) {
        videos[videoIndex].dislikes = Math.max(0, (videos[videoIndex].dislikes || 0) - 1);
        userDislikes = userDislikes.filter(id => id !== currentAcademyVideoId);
        localStorage.setItem('userDislikes', JSON.stringify(userDislikes));
        
        // تحديث شكل زر الديسلايك
        dislikeBtn.classList.remove('active', 'dislike-active');
        dislikeBtn.innerHTML = `<i class="far fa-thumbs-down"></i> <span id="video-dislike-count">${videos[videoIndex].dislikes || 0}</span> لم يعجبني`;
    }
    
    if(userLikes.includes(currentAcademyVideoId)) {
        // إزالة اللايك
        videos[videoIndex].likes = Math.max(0, (videos[videoIndex].likes || 0) - 1);
        userLikes = userLikes.filter(id => id !== currentAcademyVideoId);
        likeBtn.classList.remove('active');
        likeBtn.innerHTML = `<i class="far fa-thumbs-up"></i> <span id="video-like-count">${videos[videoIndex].likes}</span> أعجبني`;
    } else {
        // إضافة لايك
        videos[videoIndex].likes = (videos[videoIndex].likes || 0) + 1;
        userLikes.push(currentAcademyVideoId);
        likeBtn.classList.add('active');
        likeBtn.innerHTML = `<i class="fas fa-thumbs-up"></i> <span id="video-like-count">${videos[videoIndex].likes}</span> أعجبني`;
    }
    
    localStorage.setItem('academyVideos', JSON.stringify(videos));
    localStorage.setItem('userLikes', JSON.stringify(userLikes));

    // --- نظام النقاط: إضافة نقاط عند الإعجاب ---
    if (!wasLiked && userLikes.includes(currentAcademyVideoId)) {
        addPoints(ACADEMY_POINTS.LIKE_VIDEO, 'الإعجاب بدرس');
    }
}

function toggleVideoDislike() {
    if(!currentAcademyVideoId) return;
    
    const videos = JSON.parse(localStorage.getItem('academyVideos')) || [];
    const videoIndex = videos.findIndex(v => v.id === currentAcademyVideoId);
    if(videoIndex === -1) return;
    
    let userLikes = JSON.parse(localStorage.getItem('userLikes')) || [];
    let userDislikes = JSON.parse(localStorage.getItem('userDislikes')) || [];
    const likeBtn = document.getElementById('video-like-btn');
    const dislikeBtn = document.getElementById('video-dislike-btn');
    
    // إذا كان المستخدم قد ضغط like سابقاً، نقوم بإزالته أولاً
    if(userLikes.includes(currentAcademyVideoId)) {
        videos[videoIndex].likes = Math.max(0, (videos[videoIndex].likes || 0) - 1);
        userLikes = userLikes.filter(id => id !== currentAcademyVideoId);
        localStorage.setItem('userLikes', JSON.stringify(userLikes));
        
        // تحديث شكل زر اللايك
        likeBtn.classList.remove('active');
        likeBtn.innerHTML = `<i class="far fa-thumbs-up"></i> <span id="video-like-count">${videos[videoIndex].likes || 0}</span> أعجبني`;
    }

    if(userDislikes.includes(currentAcademyVideoId)) {
        // إزالة الديسلايك
        videos[videoIndex].dislikes = Math.max(0, (videos[videoIndex].dislikes || 0) - 1);
        userDislikes = userDislikes.filter(id => id !== currentAcademyVideoId);
        dislikeBtn.classList.remove('active', 'dislike-active');
        dislikeBtn.innerHTML = `<i class="far fa-thumbs-down"></i> <span id="video-dislike-count">${videos[videoIndex].dislikes}</span> لم يعجبني`;
    } else {
        // إضافة ديسلايك
        videos[videoIndex].dislikes = (videos[videoIndex].dislikes || 0) + 1;
        userDislikes.push(currentAcademyVideoId);
        dislikeBtn.classList.add('active', 'dislike-active');
        dislikeBtn.innerHTML = `<i class="fas fa-thumbs-down"></i> <span id="video-dislike-count">${videos[videoIndex].dislikes}</span> لم يعجبني`;
    }
    
    localStorage.setItem('academyVideos', JSON.stringify(videos));
    localStorage.setItem('userDislikes', JSON.stringify(userDislikes));
}

function shareAcademyVideo() {
    if(!currentAcademyVideoId) return;
    const videos = JSON.parse(localStorage.getItem('academyVideos')) || [];
    const video = videos.find(v => v.id === currentAcademyVideoId);
    if(!video) return;
    
    const text = `شاهد هذا الدرس المميز من أكاديمية مشالى: \n\n*${video.title}*\n\n${video.desc || ''}\n\nرابط الأكاديمية:\n${getStoreUrl()}academy.html`;
    
    // استخدام واجهة المشاركة الحديثة إذا كانت مدعومة
    if (navigator.share) {
        navigator.share({
            title: video.title,
            text: text,
            url: window.location.href
        }).catch(console.error);
    } else {
        // أو الفتح عبر واتساب
        window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
    }
}

function submitComment() {
    if(!currentAcademyVideoId) return;
    const input = document.getElementById('comment-input');
    const text = input.value.trim();
    if(!text) return;
    
    const videos = JSON.parse(localStorage.getItem('academyVideos')) || [];
    const videoIndex = videos.findIndex(v => v.id === currentAcademyVideoId);
    if(videoIndex === -1) return;
    
    const user = getAcademyUser();
    const newComment = {
        id: Date.now(), // إضافة معرف فريد للتعليق
        user: user.name, // استخدام اسم المستخدم الحالي
        text: text,
        date: new Date().toLocaleDateString('ar-EG'),
        replies: [], // مصفوفة الردود
        likes: 0, // لإضافة الإعجابات على التعليقات
        isNew: true // إشعار للمدير
    };
    
    if(!videos[videoIndex].comments) videos[videoIndex].comments = [];
    videos[videoIndex].comments.unshift(newComment); // إضافة في البداية

    // --- نظام النقاط: إضافة نقاط عند التعليق ---
    addPoints(ACADEMY_POINTS.COMMENT, 'إضافة تعليق');
    
    localStorage.setItem('academyVideos', JSON.stringify(videos));
    renderCommentsList(videos[videoIndex].comments);
    input.value = ''; // مسح الحقل
}

function renderCommentsList(comments) {
    const list = document.getElementById('comments-list');
    if(!list) return;
    
    if(!comments || comments.length === 0) {
        list.innerHTML = '<p style="color:#777; font-size:0.9rem; text-align:center; padding:10px;">كن أول من يعلق!</p>';
        return;
    }
    
    const userCommentLikes = JSON.parse(localStorage.getItem('userCommentLikes')) || [];

    list.innerHTML = comments.map(c => {
        const isLiked = userCommentLikes.includes(c.id);
        const likeIcon = isLiked ? 'fas' : 'far';
        const likeBtnClass = isLiked ? 'active' : '';

        return `
        <div class="comment-item" id="comment-${c.id}">
            <div>
                <div class="comment-header">
                    <span class="comment-user"><i class="fas fa-user-circle"></i> ${c.user}</span>
                    <span>${c.date}</span>
                </div>
                <div class="comment-text" style="color:#ddd;">${c.text}</div>
                <div class="comment-actions">
                    <button class="reply-btn" onclick="showReplyForm(${c.id})"><i class="fas fa-reply"></i> رد</button>
                    <button class="like-comment-btn ${likeBtnClass}" onclick="toggleCommentLike(${c.id})">
                        <i class="${likeIcon} fa-thumbs-up"></i> <span>${c.likes || 0}</span>
                    </button>
                </div>
            </div>
            <div class="replies-container" id="replies-for-${c.id}">
                ${(c.replies || []).map(r => {
                    const isAdminReply = r.user === 'مشرف';
                    return `
                    <div class="comment-item reply-item ${isAdminReply ? 'admin-reply' : ''}">
                        <div class="comment-header">
                            <span class="comment-user"><i class="fas ${isAdminReply ? 'fa-user-shield' : 'fa-user-circle'}"></i> ${r.user}</span>
                            <span>${r.date}</span>
                        </div>
                        <div class="comment-text" style="color:#ccc;">${r.text}</div>
                    </div>
                `}).join('')}
            </div>
        </div>
    `}).join('');
}

function toggleCommentLike(commentId) {
    if (!currentAcademyVideoId) return;

    const videos = JSON.parse(localStorage.getItem('academyVideos')) || [];
    const videoIndex = videos.findIndex(v => v.id === currentAcademyVideoId);
    if (videoIndex === -1 || !videos[videoIndex].comments) return;

    // ابحث عن التعليق في القائمة الرئيسية
    let comment = videos[videoIndex].comments.find(c => c.id === commentId);
    // ملاحظة: يمكن توسيع هذا البحث ليشمل الردود في المستقبل

    if (!comment) return;

    let userCommentLikes = JSON.parse(localStorage.getItem('userCommentLikes')) || [];
    const likeIndex = userCommentLikes.indexOf(commentId);

    if (likeIndex > -1) {
        // إلغاء الإعجاب
        userCommentLikes.splice(likeIndex, 1);
        comment.likes = Math.max(0, (comment.likes || 0) - 1);
    } else {
        // إضافة إعجاب
        userCommentLikes.push(commentId);
        comment.likes = (comment.likes || 0) + 1;
    }

    localStorage.setItem('academyVideos', JSON.stringify(videos));
    localStorage.setItem('userCommentLikes', JSON.stringify(userCommentLikes));

    // إعادة عرض قائمة التعليقات لتحديث الواجهة
    renderCommentsList(videos[videoIndex].comments);
}

function showReplyForm(commentId) {
    // إزالة أي نموذج رد موجود مسبقاً
    const existingForm = document.querySelector('.reply-form-container');
    if (existingForm) {
        existingForm.remove();
    }

    const parentComment = document.getElementById(`comment-${commentId}`);
    if (!parentComment) return;

    const formContainer = document.createElement('div');
    formContainer.className = 'reply-form-container';
    formContainer.innerHTML = `
        <input type="text" id="reply-input-${commentId}" placeholder="اكتب ردك..." onkeypress="if(event.key==='Enter') submitReply(${commentId})">
        <button onclick="submitReply(${commentId})">نشر</button>
        <button class="cancel-reply" onclick="this.parentElement.remove()">إلغاء</button>
    `;

    parentComment.appendChild(formContainer);
    document.getElementById(`reply-input-${commentId}`).focus();
}

function submitReply(commentId) {
    const replyInput = document.getElementById(`reply-input-${commentId}`);
    const text = replyInput.value.trim();
    if (!text) return;

    const videos = JSON.parse(localStorage.getItem('academyVideos')) || [];
    const videoIndex = videos.findIndex(v => v.id === currentAcademyVideoId);
    if (videoIndex === -1 || !videos[videoIndex].comments) return;

    const parentComment = videos[videoIndex].comments.find(c => c.id === commentId);
    if (!parentComment) return;

    const newReply = { user: 'مشرف', text: text, date: new Date().toLocaleDateString('ar-EG') };
    if (!parentComment.replies) parentComment.replies = [];
    parentComment.replies.push(newReply);

    localStorage.setItem('academyVideos', JSON.stringify(videos));
    renderCommentsList(videos[videoIndex].comments);
}

function closeVideoModal() {
    saveActiveAcademyVideoProgress();
    stopAcademyPlayerTracking();
    const fullscreenElement = document.fullscreenElement || document.webkitFullscreenElement;
    if (fullscreenElement) {
        const exitFullscreen = document.exitFullscreen || document.webkitExitFullscreen;
        if (exitFullscreen) {
            const result = exitFullscreen.call(document);
            if (result && typeof result.catch === 'function') {
                result.catch(error => console.warn('تعذر الخروج من وضع ملء الشاشة عند إغلاق الفيديو.', error));
            }
        }
    }
    document.getElementById('video-player-modal').style.display = 'none';
    const container = document.getElementById('video-frame-container');
    const fullscreenButton = document.getElementById('academy-fullscreen-btn');
    if (fullscreenButton) {
        container.replaceChildren(fullscreenButton);
    } else {
        container.innerHTML = '';
    }
    currentAcademyVideoId = null;
    applyAcademyFilters();
}
