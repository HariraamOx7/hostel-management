import { PermissionButton as Button } from '../common/PermissionControls';
import { DatePicker } from '../common/MomentPickers';
import React, { useState, useEffect } from 'react';
import { Card, Form, Select, InputNumber, Row, Col, Space, Typography, Divider, Tag } from 'antd';
import { message } from '../common/workspaceFeedback';
import { PlusOutlined, MinusCircleOutlined, SaveOutlined } from '@ant-design/icons';
import { messAPI } from '../../services/api';
import moment from 'moment';

const { Option } = Select;
const { Title } = Typography;

const DailyConsumptionForm = ({ onSuccess }) => {
  const [form] = Form.useForm();
  const entries = Form.useWatch('consumptions', form) || [];
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState([]);
  const [students, setStudents] = useState([]);
  const [mealTypes] = useState(['breakfast', 'lunch', 'dinner', 'snacks']);
  const [categories, setCategories] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [filteredItems, setFilteredItems] = useState([]);

  useEffect(() => {
    fetchItems();
    fetchCategories();
    fetchStudents();
  }, []);

  useEffect(() => {
    if (selectedCategory) {
      const filtered = items.filter(item => item.category_id === selectedCategory);
      setFilteredItems(filtered);
    } else {
      setFilteredItems(items);
    }
  }, [selectedCategory, items]);

  const fetchItems = async () => {
    try {
      const response = await messAPI.getItems();
      setItems(response.data.data || []);
    } catch (error) {
      message.error('Failed to fetch items');
    }
  };

  const fetchStudents = async () => {
    try {
      // Assuming messAPI has getStudents; adjust if using a different API like userAPI
      const response = await messAPI.getStudents(); // Or replace with appropriate API call
      setStudents(response.data.data || []);
    } catch (error) {
      message.error('Failed to fetch students');
    }
  };

  const fetchCategories = async () => {
    try {
      const response = await messAPI.getItemCategories();
      setCategories(response.data.data || []);
    } catch (error) {
      message.error('Failed to fetch categories');
    }
  };

  const handleCategoryChange = (value) => {
    setSelectedCategory(value);
  };

  const handleSubmit = async (values) => {
    setLoading(true);
    try {
      const consumption_date = values.consumption_date.format('YYYY-MM-DD');
      const meal_type = values.meal_type;
      const student_id = values.student_id;

      const consumptionsToSubmit = values.consumptions.map(consumption => {
        // compute total quantity using either explicit quantity or per-student * servings
        let totalQty = parseFloat(consumption.quantity || 0);
        const perStudent = parseFloat(consumption.qty_per_serving || 0);
        const servings = parseFloat(consumption.servings || 0);
        if ((!totalQty || totalQty <= 0) && perStudent > 0 && servings > 0) {
          totalQty = perStudent * servings;
        }
        return {
          item_id: consumption.item_id,
          quantity_consumed: totalQty,
          unit: getUnitForItem(consumption.item_id),
          consumption_date,
          meal_type,
          student_id,
          qty_per_serving: consumption.qty_per_serving,
          servings: consumption.servings
        };
      });

      await messAPI.recordBulkConsumption({ 
        student_id,
        consumptions: consumptionsToSubmit 
      });
      message.success('Consumption recorded successfully');
      form.resetFields();
      if (onSuccess) onSuccess();
    } catch (error) {
      message.error('Failed to record consumption: ' + (error.response?.data?.message || error.message));
    } finally {
      setLoading(false);
    }
  };

  const getUnitForItem = (itemId) => {
    const item = items.find(i => i.id === itemId);
    return item?.unit || item?.UOM?.abbreviation || 'unit';
  };

  const studentOptions = students.filter(student => student.userId != null).map(student => ({
    value: student.userId,
    label: [student.roll_number, student.userName].filter(Boolean).join(' · ') || String(student.userId),
  }));

  return (
    <Card>
      <Title level={4}>Record Daily Consumption</Title>
      <Form
        form={form}
        onFinish={handleSubmit}
        layout="vertical"
        initialValues={{
          consumption_date: moment(),
          meal_type: 'lunch',
          student_id: undefined,
          consumptions: [{}]
        }}
      >
        <Row gutter={16}>
          <Col xs={24} md={8}>
            <Form.Item
              name="student_id"
              label="Student"
              rules={[{ required: true, message: 'Please select student' }]}
            >
              <Select
                showSearch
                placeholder="Search student by roll number or name"
                optionFilterProp="label"
                options={studentOptions}
                style={{ width: '100%' }}
              />
            </Form.Item>
          </Col>
          <Col xs={24} md={8}>
            <Form.Item
              name="consumption_date"
              label="Consumption Date"
              rules={[{ required: true, message: 'Please select date' }]}
            >
              <DatePicker style={{ width: '100%' }} />
            </Form.Item>
          </Col>
          <Col xs={24} md={8}>
            <Form.Item
              name="meal_type"
              label="Meal Type"
              rules={[{ required: true, message: 'Please select meal type' }]}
            >
              <Select>
                {mealTypes.map(type => (
                  <Option key={type} value={type}>
                    {type.charAt(0).toUpperCase() + type.slice(1)}
                  </Option>
                ))}
              </Select>
            </Form.Item>
          </Col>
        </Row>

        <Divider titlePlacement="left">Items Consumed</Divider>
        
        <Row style={{ marginBottom: 16 }}>
          <Col span={24}>
            <Select
              aria-label="Filter items by category"
              placeholder="Filter by category"
              allowClear
              style={{ width: 200 }}
              onChange={handleCategoryChange}
            >
              {categories.map(category => (
                <Option key={category.id} value={category.id}>{category.name}</Option>
              ))}
            </Select>
          </Col>
        </Row>

        <Form.List name="consumptions">
          {(fields, { add, remove, move }) => (
            <>
              {fields.map(({ key, name, ...restField }, index) => (
                <Row key={key} gutter={16} align="middle" style={{ marginBottom: 8 }}>
                  <Col xs={24} sm={8}>
                    <Form.Item
                      {...restField}
                      name={[name, 'item_id']}
                      label={`Item ${index + 1}`}
                      rules={[{ required: true, message: 'Select item' }]}
                    >
                      <Select
                        placeholder="Select item"
                        showSearch
                        optionFilterProp="children"
                      >
                        {filteredItems.map(item => (
                          <Option key={item.id} value={item.id}>
                            {item.name}
                          </Option>
                        ))}
                      </Select>
                    </Form.Item>
                  </Col>
                  <Col xs={12} sm={4}>
                    <Form.Item
                      {...restField}
                      name={[name, 'qty_per_serving']}
                      label={`Per student ${index + 1}`}
                      rules={[{ required: false }]}
                    >
                      <InputNumber
                        placeholder="Per student" 
                        style={{ width: '100%' }}
                        min={0}
                        step={0.1}
                      />
                    </Form.Item>
                  </Col>
                  <Col xs={12} sm={4}>
                    <Form.Item
                      {...restField}
                      name={[name, 'servings']}
                      label={`Servings ${index + 1}`}
                      rules={[{ required: false }]}
                    >
                      <InputNumber
                        placeholder="Servings" 
                        style={{ width: '100%' }}
                        min={0}
                        step={1}
                      />
                    </Form.Item>
                  </Col>
                  <Col xs={16} sm={4}>
                    <Form.Item
                      {...restField}
                      name={[name, 'quantity']}
                      label={`Total quantity ${index + 1}${entries[index]?.item_id ? ' (' + getUnitForItem(entries[index].item_id) + ')' : ''}`}
                      dependencies={[['consumptions', name, 'qty_per_serving'], ['consumptions', name, 'servings']]}
                      rules={[{
                        validator(_, value) {
                          const row = form.getFieldValue(['consumptions', name]) || {};
                          const explicit = Number(value);
                          const computed = Number(row.qty_per_serving) * Number(row.servings);
                          if ((Number.isFinite(explicit) && explicit > 0) || (Number.isFinite(computed) && computed > 0)) {
                            return Promise.resolve();
                          }
                          return Promise.reject(new Error('Enter total quantity or both per-student and servings.'));
                        },
                      }]}
                    >
                      <InputNumber 
                        placeholder="Total qty" 
                        style={{ width: '100%' }} 
                        min={0.01} 
                        step={0.1} 
                      />
                    </Form.Item>
                  </Col>
                  <Col xs={24} sm={4}>
                    <div className="flex flex-wrap justify-end gap-1">
                      {fields.length > 1 && <Button type="text" disabled={!index || loading}
                        aria-label={`Move item ${index + 1} up`} onClick={() => move(name, name - 1)}>Up</Button>}
                      <Button danger type="text" disabled={fields.length === 1 || loading}
                        aria-label={`Remove item ${index + 1}`} onClick={() => remove(name)} icon={<MinusCircleOutlined />} />
                    </div>
                  </Col>
                </Row>
              ))}
              <Form.Item>
                <Button type="dashed" onClick={() => add()} block icon={<PlusOutlined />}>
                  Add Item
                </Button>
              </Form.Item>
            </>
          )}
        </Form.List>

        <Form.Item>
          <Button permissionAction="create" 
            type="primary" 
            htmlType="submit" 
            loading={loading} 
            icon={<SaveOutlined />}
          >
            Record Consumption
          </Button>
        </Form.Item>
      </Form>
    </Card>
  );
};

export default DailyConsumptionForm;