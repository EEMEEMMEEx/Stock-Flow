import './polyfills';
import { Document, Page, Text, View } from '@react-pdf/renderer';
import {
  sharedReportStyles,
  registerThaiPdfFonts,
  formatPrintDateThai,
  ReportCorporateHeader,
  ReportMetadataGrid,
  ReportTableHeader,
  ReportSummaryRow,
  ReportSignatureSection,
  ReportPageFooter,
} from '@/lib/pdf-report-shared';
import { formatReportQuantity } from '@/lib/reportPdfData';
import { resolveStorageUrl } from '@/lib/r2Storage';
import { buildStockInReceiptPdfData } from '@/lib/stockInReceiptPdfData';

registerThaiPdfFonts();

const RECEIPT_COLUMNS = [
  {
    key: 'seq',
    label: '#',
    width: '5%',
    render: (row) => <Text style={sharedReportStyles.tdTextCenter}>{row.seq}</Text>,
  },
  {
    key: 'itemType',
    label: 'ประเภท',
    width: '7%',
    render: (row) => <Text style={sharedReportStyles.tdTextCenter}>{row.itemType}</Text>,
  },
  {
    key: 'sku',
    label: 'SKU / Part No.',
    width: '15%',
    render: (row) => <Text style={sharedReportStyles.tdText}>{row.sku}</Text>,
  },
  {
    key: 'itemName',
    label: 'ชื่อรายการพัสดุ',
    width: '25%',
    render: (row) => (
      <View>
        <Text style={sharedReportStyles.tdTextBold}>
          {row.isChild ? `  - ${row.itemName}` : row.itemName}
        </Text>
        {row.isChild && row.parentSku ? (
          <Text style={[sharedReportStyles.tdText, { fontSize: 7.5, color: '#64748b' }]}>
            Parent: {row.parentSku}
          </Text>
        ) : null}
      </View>
    ),
  },
  {
    key: 'model',
    label: 'รุ่น / ยี่ห้อ',
    width: '11%',
    render: (row) => <Text style={sharedReportStyles.tdText}>{row.model}</Text>,
  },
  {
    key: 'quantity',
    label: 'จำนวน',
    width: '8%',
    render: (row) => (
      <Text
        style={[
          sharedReportStyles.tdTextRight,
          row.quantity >= 0 ? sharedReportStyles.stockInText : sharedReportStyles.stockOutText,
        ]}
      >
        {row.signedQuantity}
      </Text>
    ),
  },
  {
    key: 'unit',
    label: 'หน่วย',
    width: '6%',
    render: (row) => <Text style={sharedReportStyles.tdTextCenter}>{row.unit}</Text>,
  },
  {
    key: 'remarks',
    label: 'S/N / หมายเหตุ',
    width: '23%',
    render: (row) => {
      const hasSerials = Array.isArray(row.serialNumbers) && row.serialNumbers.length > 0;
      const hasOther = Array.isArray(row.otherRemarks) && row.otherRemarks.length > 0;
      if (!hasSerials && !hasOther) {
        return <Text style={sharedReportStyles.tdText}>-</Text>;
      }
      return (
        <View>
          {hasSerials ? (
            <View>
              <Text style={[sharedReportStyles.tdTextBold, { fontSize: 8, color: '#334155' }]}>
                {`S/N (${row.serialNumbers.length}):`}
              </Text>
              {row.serialNumbers.map((sn, snIdx) => (
                <Text
                  key={`${row.id}-sn-${snIdx}`}
                  style={[sharedReportStyles.tdText, { fontSize: 7.5, lineHeight: 1.2 }]}
                >
                  {sn}
                </Text>
              ))}
            </View>
          ) : null}
          {hasOther ? (
            <Text
              style={[
                sharedReportStyles.tdText,
                hasSerials ? { marginTop: 2, color: '#475569' } : null,
              ]}
            >
              {row.otherRemarks.join(' | ')}
            </Text>
          ) : null}
        </View>
      );
    },
  },
];

const WRAPPABLE_SERIAL_THRESHOLD = 10;

const ReceiptTableRow = ({ columns, item, index, isEven }) => {
  const allowWrap = (item.serialNumbers?.length || 0) > WRAPPABLE_SERIAL_THRESHOLD;
  return (
    <View
      style={[
        sharedReportStyles.tableRow,
        isEven ? sharedReportStyles.tableRowEven : sharedReportStyles.tableRowOdd,
      ]}
      wrap={allowWrap}
    >
      {columns.map((col, idx) => {
        const isLast = idx === columns.length - 1;
        return (
          <View
            key={col.key}
            style={[
              sharedReportStyles.td,
              { width: col.width },
              isLast ? { borderRightWidth: 0 } : null,
            ]}
          >
            {col.render(item, index)}
          </View>
        );
      })}
    </View>
  );
};

export const StockInReceiptPDF = ({
  order,
  items = [],
  viewerProfile = null,
  assignedApprover = null,
  logoSrc = '/images/logo.png',
  printDateStr,
}) => {
  const effectivePrintDate = printDateStr || formatPrintDateThai();
  const data = buildStockInReceiptPdfData(order, items, {
    viewerProfile,
    assignedApprover,
    resolveUrl: resolveStorageUrl,
  });

  const metadataFields = [
    {
      key: 'warehouse',
      label: 'คลังสินค้า / โครงการปลายทาง',
      value: data.warehouseDisplay,
    },
    {
      key: 'status',
      label: 'สถานะเอกสาร',
      value: data.statusLabel,
    },
    {
      key: 'supplier',
      label: 'ผู้จำหน่าย / ผู้จัดส่ง (Supplier)',
      value: data.supplier,
    },
    {
      key: 'poNumber',
      label: 'เลขที่ใบสั่งซื้อ (PO Number)',
      value: data.poNumber,
    },
    {
      key: 'recorder',
      label: 'ผู้บันทึกรับเข้า',
      value: data.recorderName,
    },
    {
      key: 'receiptDate',
      label: 'วันที่รับเข้า',
      value: data.receiptDateStr,
    },
    {
      key: 'notes',
      label: 'หมายเหตุ',
      value: data.notes,
      fullWidth: true,
    },
    ...(data.rejectionReason
      ? [
          {
            key: 'rejectionReason',
            label: 'เหตุผลที่ปฏิเสธ',
            value: data.rejectionReason,
            fullWidth: true,
            valueColor: '#dc2626',
          },
        ]
      : []),
  ];

  const signatureBoxes = [
    {
      key: 'recorder',
      title: 'ผู้บันทึกรับเข้าพัสดุ',
      signatureUrl: data.recorderSignatureUrl,
      name: `( ${data.recorderDisplayName} )`,
      position: data.recorderPosition,
      dateText: `วันที่: ${data.receiptDateDisplay}`,
    },
    {
      key: 'approver',
      title: 'ผู้อนุมัติ / ผู้ตรวจสอบคลัง',
      signatureUrl: data.approverSignatureUrl,
      name: `( ${data.approverDisplayName} )`,
      position: data.approverPosition,
      dateText: `วันที่: ${data.approvedDateDisplay}`,
    },
  ];

  const summaryRowEl = (
    <ReportSummaryRow
      rowStyle={sharedReportStyles.warehouseSubtotalRow}
      labelWidth="63%"
      label={`รวมทั้งหมด ${formatReportQuantity(data.totalItemCount)} รายการ`}
      labelStyle={sharedReportStyles.warehouseSubtotalLabel}
      cells={[
        {
          key: 'netQty',
          width: '8%',
          content: (
            <Text
              style={[
                sharedReportStyles.tdTextRight,
                data.netReceivedQty >= 0
                  ? sharedReportStyles.stockInText
                  : sharedReportStyles.stockOutText,
              ]}
            >
              {data.signedNetReceivedQty}
            </Text>
          ),
        },
        {
          key: 'unit',
          width: '6%',
          content: <Text style={sharedReportStyles.tdTextCenter}>หน่วย</Text>,
        },
        {
          key: 'summary',
          width: '23%',
          content: (
            <Text style={sharedReportStyles.tdTextBold}>
              ยอดรับเข้าสุทธิ: {data.formattedNetReceivedQty} หน่วย
            </Text>
          ),
        },
      ]}
    />
  );

  const leadingRows = data.rows.length > 1 ? data.rows.slice(0, -1) : [];
  const lastRow = data.rows.length > 0 ? data.rows[data.rows.length - 1] : null;
  const lastRowCanWrap = (lastRow?.serialNumbers?.length || 0) > WRAPPABLE_SERIAL_THRESHOLD;

  return (
    <Document>
      <Page size="A4" style={sharedReportStyles.page}>
        <View>
          <ReportCorporateHeader
            logoSrc={logoSrc}
            badgeText={data.docCode}
            printDateStr={effectivePrintDate}
            reportTitle="ใบรับเข้าพัสดุ (Stock-In Receipt)"
            scopeText={`สถานะ: ${data.statusLabel}`}
          />
          <ReportMetadataGrid fields={metadataFields} />
        </View>

        <View style={sharedReportStyles.warehouseHeaderBlock} fixed>
          <View style={sharedReportStyles.warehouseBanner}>
            <Text style={sharedReportStyles.warehouseBannerTitle}>
              รายการพัสดุที่รับเข้า — {data.warehouseDisplay}
            </Text>
            <Text style={sharedReportStyles.warehouseBannerMeta}>
              {formatReportQuantity(data.totalItemCount)} รายการ | สุทธิ {data.signedNetReceivedQty} หน่วย
            </Text>
          </View>

          <ReportTableHeader columns={RECEIPT_COLUMNS} />
        </View>

        <View style={sharedReportStyles.tableBody}>
          {data.rows.length === 0 ? (
            <View wrap={false}>
              <View style={sharedReportStyles.emptyRow}>
                <Text style={sharedReportStyles.emptyRowText}>ไม่มีข้อมูล (No data)</Text>
              </View>
              {summaryRowEl}
            </View>
          ) : (
            <>
              {leadingRows.map((row, idx) => (
                <ReceiptTableRow
                  key={row.id}
                  columns={RECEIPT_COLUMNS}
                  item={row}
                  index={idx}
                  isEven={idx % 2 === 1}
                />
              ))}
              {lastRowCanWrap ? (
                <>
                  <ReceiptTableRow
                    key={lastRow.id}
                    columns={RECEIPT_COLUMNS}
                    item={lastRow}
                    index={data.rows.length - 1}
                    isEven={(data.rows.length - 1) % 2 === 1}
                  />
                  <View wrap={false}>{summaryRowEl}</View>
                </>
              ) : (
                <View wrap={false}>
                  <ReceiptTableRow
                    key={lastRow.id}
                    columns={RECEIPT_COLUMNS}
                    item={lastRow}
                    index={data.rows.length - 1}
                    isEven={(data.rows.length - 1) % 2 === 1}
                  />
                  {summaryRowEl}
                </View>
              )}
            </>
          )}
        </View>

        {data.attachments.length > 0 ? (
          <View style={sharedReportStyles.attachmentCard} wrap={false}>
            <Text style={sharedReportStyles.attachmentCardTitle}>
              เอกสารแนบอ้างอิง ({formatReportQuantity(data.attachments.length)} ไฟล์)
            </Text>
            {data.attachments.map((att, idx) => (
              <Text key={att.key || idx} style={sharedReportStyles.attachmentItemText}>
                {idx + 1}. {att.name}
              </Text>
            ))}
          </View>
        ) : null}

        <ReportSignatureSection boxes={signatureBoxes} />

        <ReportPageFooter />
      </Page>
    </Document>
  );
};
