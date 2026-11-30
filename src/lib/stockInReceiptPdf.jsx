import { Document, Page, Text, View, StyleSheet, Font, Image } from '@react-pdf/renderer';
import { formatI18nDate } from '@/lib/i18n-format';
import { normalizeAttachmentsPayload } from '@/lib/stockInSubmission';

Font.register({
  family: 'THSarabunNew',
  fonts: [
    { src: '/fonts/THSarabunNew.ttf' },
    { src: '/fonts/THSarabunNew Italic.ttf', fontStyle: 'italic' },
    { src: '/fonts/THSarabunNew Bold.ttf', fontWeight: 'bold' },
    { src: '/fonts/THSarabunNew BoldItalic.ttf', fontWeight: 'bold', fontStyle: 'italic' },
  ],
});

const STATUS_LABELS = {
  completed: 'รับเข้าคลังสำเร็จ (Completed)',
  pending_approval: 'รออนุมัติ (Pending Approval)',
  draft: 'แบบร่าง (Draft)',
  rejected: 'ถูกปฏิเสธ / ยกเลิก (Rejected)',
};

const styles = StyleSheet.create({
  page: {
    fontFamily: 'THSarabunNew',
    padding: '12mm 14mm 24mm 14mm',
    fontSize: 12,
    color: '#0f172a',
    backgroundColor: '#ffffff',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 8,
    borderBottomWidth: 1.5,
    borderBottomColor: '#059669',
    marginBottom: 10,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  logo: {
    height: 36,
    width: 86,
    objectFit: 'contain',
    marginRight: 8,
  },
  companyNameTh: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#0f172a',
    lineHeight: 1.15,
  },
  companyNameEn: {
    fontFamily: 'Helvetica',
    fontSize: 7.5,
    color: '#059669',
    letterSpacing: 0.4,
    marginTop: 1,
  },
  headerRight: {
    alignItems: 'flex-end',
  },
  docBadge: {
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#a7f3d0',
    borderRadius: 3,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginBottom: 3,
  },
  docBadgeText: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#047857',
  },
  printDate: {
    fontSize: 9,
    color: '#64748b',
  },
  titleBlock: {
    alignItems: 'center',
    marginBottom: 10,
  },
  titleTh: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#0f172a',
  },
  titleEn: {
    fontFamily: 'Helvetica',
    fontSize: 8.5,
    color: '#475569',
    letterSpacing: 0.6,
  },
  metaBox: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 4,
    padding: 8,
    marginBottom: 10,
  },
  metaCell: {
    width: '50%',
    paddingVertical: 2,
    paddingRight: 8,
  },
  metaLabel: {
    fontSize: 10,
    color: '#64748b',
  },
  metaValue: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#0f172a',
  },
  table: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 3,
    overflow: 'hidden',
    marginBottom: 10,
  },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: '#f1f5f9',
    borderBottomWidth: 1,
    borderBottomColor: '#cbd5e1',
    paddingVertical: 5,
    paddingHorizontal: 4,
    fontWeight: 'bold',
    fontSize: 11,
  },
  tableRow: {
    flexDirection: 'row',
    borderBottomWidth: 0.5,
    borderBottomColor: '#e2e8f0',
    paddingVertical: 4,
    paddingHorizontal: 4,
    fontSize: 11,
  },
  tableRowChild: {
    backgroundColor: '#f8fafc',
  },
  colSeq: { width: '6%', textAlign: 'center' },
  colType: { width: '9%', textAlign: 'center' },
  colSku: { width: '16%' },
  colName: { width: '31%' },
  colModel: { width: '13%' },
  colQty: { width: '9%', textAlign: 'right', fontWeight: 'bold' },
  colUnit: { width: '7%', textAlign: 'center' },
  colNote: { width: '9%' },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: '#ecfdf5',
    borderTopWidth: 1,
    borderTopColor: '#a7f3d0',
    paddingVertical: 5,
    paddingHorizontal: 8,
    fontSize: 12,
    fontWeight: 'bold',
    color: '#065f46',
  },
  attachmentsBox: {
    marginBottom: 12,
    padding: 6,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 3,
  },
  attachmentsTitle: {
    fontSize: 11,
    fontWeight: 'bold',
    marginBottom: 2,
    color: '#334155',
  },
  attachmentLine: {
    fontSize: 10,
    color: '#475569',
  },
  signatureSection: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 18,
    gap: 16,
  },
  signatureBox: {
    width: '47%',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 4,
    padding: 10,
    alignItems: 'center',
  },
  sigTitle: {
    fontSize: 12,
    fontWeight: 'bold',
    marginBottom: 26,
    color: '#0f172a',
  },
  sigLine: {
    width: '80%',
    borderBottomWidth: 0.8,
    borderBottomColor: '#64748b',
    marginBottom: 4,
  },
  sigName: {
    fontSize: 11,
    color: '#0f172a',
  },
  sigDate: {
    fontSize: 10,
    color: '#64748b',
    marginTop: 2,
  },
  footer: {
    position: 'absolute',
    bottom: 10,
    left: 40,
    right: 40,
    flexDirection: 'row',
    justifyContent: 'space-between',
    fontSize: 9,
    color: '#94a3b8',
  },
});

export const StockInReceiptPDF = ({ order, items = [] }) => {
  const status = order?.status || 'completed';
  const totalQty = items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
  const attachments = normalizeAttachmentsPayload(order?.attachment_urls || []);
  const docCode = order?.id ? `SI-${String(order.id).slice(0, 8).toUpperCase()}` : 'SI-RECEIPT';
  const printDate = formatI18nDate(new Date().toISOString(), 'dd/MM/yyyy HH:mm');
  const receiptDate = order?.created_at
    ? formatI18nDate(order.created_at, 'dd/MM/yyyy HH:mm')
    : '-';
  const approvedDate = order?.approved_at
    ? formatI18nDate(order.approved_at, 'dd/MM/yyyy HH:mm')
    : null;

  const projectLabel = [
    order?.projects?.project_code ? `[${order.projects.project_code}]` : '',
    order?.projects?.name || '-',
    order?.projects?.location ? `(${order.projects.location})` : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <Image src="/images/logo.png" style={styles.logo} />
            <View>
              <Text style={styles.companyNameTh}>StockFlow Inventory Management</Text>
              <Text style={styles.companyNameEn}>STOCK-IN RECEIPT & WAREHOUSE LOG</Text>
            </View>
          </View>
          <View style={styles.headerRight}>
            <View style={styles.docBadge}>
              <Text style={styles.docBadgeText}>{docCode}</Text>
            </View>
            <Text style={styles.printDate}>พิมพ์เมื่อ: {printDate}</Text>
          </View>
        </View>

        <View style={styles.titleBlock}>
          <Text style={styles.titleTh}>ใบรับเข้าพัสดุ</Text>
          <Text style={styles.titleEn}>STOCK-IN RECEIPT DOCUMENT</Text>
        </View>

        <View style={styles.metaBox}>
          <View style={styles.metaCell}>
            <Text style={styles.metaLabel}>คลังสินค้า / โครงการปลายทาง</Text>
            <Text style={styles.metaValue}>{projectLabel}</Text>
          </View>
          <View style={styles.metaCell}>
            <Text style={styles.metaLabel}>สถานะเอกสาร</Text>
            <Text style={styles.metaValue}>{STATUS_LABELS[status] || status}</Text>
          </View>
          <View style={styles.metaCell}>
            <Text style={styles.metaLabel}>ผู้จำหน่าย / ผู้จัดส่ง (Supplier)</Text>
            <Text style={styles.metaValue}>{order?.supplier || '-'}</Text>
          </View>
          <View style={styles.metaCell}>
            <Text style={styles.metaLabel}>เลขที่ใบสั่งซื้อ (PO Number)</Text>
            <Text style={styles.metaValue}>{order?.po_number || '-'}</Text>
          </View>
          <View style={styles.metaCell}>
            <Text style={styles.metaLabel}>ผู้บันทึกรับเข้า</Text>
            <Text style={styles.metaValue}>{order?.profiles?.full_name || '-'}</Text>
          </View>
          <View style={styles.metaCell}>
            <Text style={styles.metaLabel}>วันที่รับเข้า</Text>
            <Text style={styles.metaValue}>{receiptDate}</Text>
          </View>
          {order?.notes && (
            <View style={{ width: '100%', paddingTop: 4 }}>
              <Text style={styles.metaLabel}>หมายเหตุ</Text>
              <Text style={styles.metaValue}>{order.notes}</Text>
            </View>
          )}
        </View>

        <View style={styles.table}>
          <View style={styles.tableHeader} fixed>
            <Text style={styles.colSeq}>#</Text>
            <Text style={styles.colType}>ประเภท</Text>
            <Text style={styles.colSku}>SKU / Part No.</Text>
            <Text style={styles.colName}>ชื่อรายการพัสดุ</Text>
            <Text style={styles.colModel}>รุ่น / ยี่ห้อ</Text>
            <Text style={styles.colQty}>จำนวน</Text>
            <Text style={styles.colUnit}>หน่วย</Text>
            <Text style={styles.colNote}>S/N / หมายเหตุ</Text>
          </View>

          {items.map((item, idx) => {
            const isChild = item.item_type === 'CHILD' || Boolean(item.parent_sku);
            const itemName =
              item.items?.name && item.items.name !== item.items?.sku
                ? item.items.name
                : item.notes || item.items?.name || item.items?.sku || '-';
            const skuText = item.items?.sku || item.part_number || '-';
            const noteParts = [
              item.serial_number ? `S/N:${item.serial_number}` : '',
              item.part_number && item.part_number !== skuText ? `PN:${item.part_number}` : '',
              item.notes && item.notes !== itemName ? item.notes : '',
            ].filter(Boolean);

            return (
              <View
                key={item.id || idx}
                style={[styles.tableRow, isChild && styles.tableRowChild]}
                wrap={false}
              >
                <Text style={styles.colSeq}>{idx + 1}</Text>
                <Text style={styles.colType}>{isChild ? 'CHILD' : 'PARENT'}</Text>
                <Text style={styles.colSku}>{skuText}</Text>
                <Text style={styles.colName}>{isChild ? `  - ${itemName}` : itemName}</Text>
                <Text style={styles.colModel}>{item.model || item.items?.model || '-'}</Text>
                <Text style={styles.colQty}>+{item.quantity}</Text>
                <Text style={styles.colUnit}>{item.items?.unit || 'ชิ้น'}</Text>
                <Text style={styles.colNote}>{noteParts.join(' | ') || '-'}</Text>
              </View>
            );
          })}

          <View style={styles.summaryRow}>
            <Text>รวมทั้งหมด {items.length} รายการ</Text>
            <Text>ยอดรับเข้าสุทธิ: {totalQty.toLocaleString()} หน่วย</Text>
          </View>
        </View>

        {attachments.length > 0 && (
          <View style={styles.attachmentsBox} wrap={false}>
            <Text style={styles.attachmentsTitle}>เอกสารแนบอ้างอิง ({attachments.length} ไฟล์)</Text>
            {attachments.map((att, index) => (
              <Text key={att.key || index} style={styles.attachmentLine}>
                {index + 1}. {att.name}
              </Text>
            ))}
          </View>
        )}

        <View style={styles.signatureSection} wrap={false}>
          <View style={styles.signatureBox}>
            <Text style={styles.sigTitle}>ผู้บันทึกรับเข้าพัสดุ</Text>
            <View style={styles.sigLine} />
            <Text style={styles.sigName}>( {order?.profiles?.full_name || '....................................'} )</Text>
            <Text style={styles.sigDate}>วันที่: {receiptDate}</Text>
          </View>

          <View style={styles.signatureBox}>
            <Text style={styles.sigTitle}>ผู้อนุมัติ / ผู้ตรวจสอบคลัง</Text>
            <View style={styles.sigLine} />
            <Text style={styles.sigName}>
              ( {order?.approved_by_name || (status === 'completed' ? order?.profiles?.full_name : null) || '....................................'} )
            </Text>
            <Text style={styles.sigDate}>วันที่: {approvedDate || (status === 'completed' ? receiptDate : '....../....../......')}</Text>
          </View>
        </View>

        <View style={styles.footer} fixed>
          <Text>StockFlow System — เอกสารใบรับเข้าพัสดุ ({docCode})</Text>
          <Text render={({ pageNumber, totalPages }) => `หน้า ${pageNumber} จาก ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
};
